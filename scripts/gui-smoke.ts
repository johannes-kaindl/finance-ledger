/**
 * GUI-Smoke-Treiber — fährt die Checkliste aus `docs/SMOKE.md` gegen ein **laufendes**
 * Obsidian statt von Hand (CORE-TEST-02 b).
 *
 * Warum getrackt: Die Zusage von E3 ist eine Grenze — der Importer darf seine eigenen
 * Frontmatter-Felder überschreiben und muss alles andere unberührt lassen. Gegen erfundene
 * Notizen ist das trivial grün; interessant wird es an Notizen mit deutscher Komma-Schreibweise,
 * eigenen Feldern und einem gewachsenen „📌 Notizen"-Abschnitt (das getrackte Fixture trägt
 * sie). Der Treiber misst deshalb **Vorher gegen Nachher am selben Vault** statt gegen
 * eingetragene Sollwerte: so muss niemand diese Datei nachziehen, wenn sich die Daten ändern.
 *
 * Dazu die drei Pfade, die seit 0.3.0 ohne Node-API laufen (Konten-Quelle im Import-Modal,
 * CSV-Vorschau, Schnappschuss mit Rotation vor einem Regel-Schreibvorgang). Sie waren bis dahin
 * nur einmal von Hand belegt; jeder dieser Prüfpunkte hat eine Gegenprobe, die ihn rot macht,
 * wenn der Pfad bricht.
 *
 * Bilanz in vier Zuständen (CORE-TEST-19): grün · rot · übersprungen · nichts gemessen. Nenner ist
 * `PUNKTE`; ein Punkt, der nie aufgezeichnet wurde, zählt als „nichts gemessen". Exit 0 grün,
 * 1 rot oder nichts gemessen, 2 Abbruch.
 *
 * ## Lauf (Zweitinstanz, eigenes Profil, eigener Port; die reguläre Instanz wird nie angefasst)
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=finance-ledger`.
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   Setup (`--setup`): Vault aus docs/images/fixture bauen + Plugin deployen
 *
 * Der erste Lauf nach der Profilanlage ist ein Aufwärmlauf und zählt nicht; je Messlauf ein
 * frischer Prozess. Den Vertrauensdialog und den Restricted Mode erledigt `bereiteInstanzVor`.
 * Der Treiber setzt den Finanzordner selbst, falls `--setup` (das `data.json` löscht) davor lief.
 * Beendet wird nur der eigene Prozess über seine PID. `--port` ist Pflicht (kein Standardport:
 * 9222 gehört der regulären Instanz).
 *
 * ## Fenster-Sichtbarkeit
 *
 * Bis 2026-10-12 stand hier „bewusst kein `requireVisible`": der Smoke las nur Dateien und
 * Meldungstexte, und ein harter Abbruch bei `hidden` hätte den Lauf davon abhängig gemacht, ob
 * jemand am Rechner sitzt. Das trug, solange es keine Maus gab. Die Prüfpunkte für das Import-Modal
 * und das Regel-Modal brauchen einen echten Mausklick (`clickReal`; ein `.click()` auf den
 * „Klassifizieren“-Knopf öffnet nichts), und der setzt ein sichtbares Fenster voraus. Seit Welle 4b
 * ist `requireVisible` auf den Space-Fall verengt und kämpft nicht mehr um den Vordergrund; es
 * läuft deshalb jetzt als erste Anweisung nach dem Verbinden.
 *
 * Der Import der Brücke geht zwei Ebenen hoch wie in den anderen Plugins.
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { cwd } from "node:process";

import { kategorieMapping } from "../src/vendor/kit-app/finance-ledger/core/aggregate/kategorien.js";
import { normalizeWurzeln } from "../src/vendor/kit-app/finance-ledger/core/accounts/wurzeln.js";
import { Vorbedingung, createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import {
  attachTo,
  beimAbbruch,
  bereiteInstanzVor,
  clearNotices,
  clickReal,
  istAbgebrochen,
  notices,
  pollUntil,
  requireVisible,
  schliesseEinstellungen,
  type Cdp,
} from "../../../tools/obsidian-cdp/cdp.js";
import { buildVault, requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";

const REPO_NAME = "finance-ledger";
const PLUGIN_ID = "finance-ledger";
const COMMAND_ID = `${PLUGIN_ID}:finance-rebuild-journal`;
const IMPORT_COMMAND_ID = `${PLUGIN_ID}:finance-import-csv`;
const TBC_COMMAND_ID = `${PLUGIN_ID}:open-tbc-triage`;
/** Finanzordner des getrackten Fixtures (`docs/images/fixture/notes/Finance`). */
const FINANZORDNER = "Finance";
/** Konto-`id` aus `konten.yaml` des Fixtures, zu dem die CSV `…ME00000001…` gehört. */
const KONTO_ID = "checking";
/** Zeile, die der Treiber in einen Nutzer-Abschnitt schreibt, um ihn prüfbar zu machen.
 *  Sie geht im `finally` wieder heraus. */
const SPUR = "<!-- gui-smoke: diese Zeile muss den Import überleben -->";
/** Konto der Regel, die der Schnappschuss-Punkt anlegt — daran erkennt das Aufräumen Reste. */
/** Die Wurzeln des Fixtures (`kontowurzeln` in `docs/images/fixture/notes/Finance/konten.yaml`). */
const FIXTURE_WURZELN = normalizeWurzeln({ asset: "Assets", liability: "Liabilities", income: "Income", expense: "Expenses", equity: "Equity", clearing: "Clearing" });
const SMOKE_KONTO = "Expenses:GuiSmoke:Test";
const KONTEN_NAME = "konten.yaml";
const KONTEN_WEG = "konten.yaml.gui-smoke";
/** Ordner und Notiz-Art der Berichte (E5). Der Treiber leert sie vor dem Lauf, damit „entstehen“ nichts Altes liest. */
const BERICHT_ORDNER = [
  { ordner: "40-Monatsberichte", art: "monatsbericht" },
  { ordner: "70-Quartalsberichte", art: "quartalsbericht" },
  { ordner: "80-Jahresberichte", art: "jahresbericht" },
] as const;

/** Ordner und Notiz-Art der Dimensions-Notizen (E6); wie die Berichte erzeugt und vor dem Lauf geleert. */
const DIMENSION_ORDNER = [
  { ordner: "45-Kategorien", art: "kategorie-note" },
  { ordner: "60-Empfänger", art: "empfaenger-note" },
  { ordner: "50-Tx-Typen", art: "tx-typ-note" },
] as const;

/** Ordner der Sparziel-Notizen (E7); wie die übrigen erzeugten Notizen vor dem Lauf geleert. */
const SPARZIEL_ORDNER = [{ ordner: "30-Sparziele" }] as const;

/** Alle Prüfpunkte (Nenner der Bilanz). Zweig-Alternativen tragen einen Namen, nie zwei. */
const SCHREIBWEISEN_PUNKT = "Kontonummern in mehreren Schreibweisen: jede Buchung beim richtigen Konto, keine doppelt";
const SCHMAL_PUNKT = "Schmale Spalte: Beträge in Dashboard und Salden bleiben innerhalb des rechten Rands";
const EINSTELLUNGEN_PUNKT = "Einstellungen, Gruppe Regel-Verwaltung: die drei Stellungen und der Archivordner speichern über die Oberfläche in data.json";
const CSV_ZURUECK_PUNKT = "CSV ersetzen, zurückholen: die Datei mit BOM ist wieder byte-gleich";
const KONTONUMMER_PUNKT = "Import-Report: die Nummer eines Kontos, das nicht eingerichtet ist, steht in beiden Tabellen als Text";
const MANDAT_PUNKT = "Mandats-Notiz: Obsidian liest die Eigenschaften auch bei einem Doppelpunkt in der Mandatsreferenz";
const OHNE_ASCII_PUNKT = "Regel aus einem Muster ohne ASCII-Zeichen heißt regel.md, „Zurückholen“ nimmt sie wieder weg";

const PUNKTE = [
  "Plugin ist geladen",
  "Befehl ist registriert",
  "Konto-Notizen gefunden",
  "Keine liegen gebliebene Pruef-Spur aus einem abgebrochenen frueheren Lauf",
  "Vorzustand aufgenommen",
  "Prüf-Spur im eigenen Abschnitt gesetzt",
  "Import lief ohne Fehlermeldung",
  "Meldung nennt eine Buchungszahl",
  "Meldung nennt nachgezogene Notizen",
  "anfangssaldo_eur unverändert — samt Komma-Schreibweise",
  "created unverändert (Sperrliste)",
  "Eigener Abschnitt überlebt zeichengenau (samt gesetzter Spur)",
  "Fremde Frontmatter-Felder überleben",
  "Alle Konto-Notizen tragen den Marker-Block",
  "journal.ledger ist da und nicht leer",
  "opening_balances.ledger trägt Eröffnungsbuchungen",
  "…und keine „fehlt\"-Zeilen (Komma-Schreibweise gelesen)",
  "Vertrags-Notiz hat Stichprobe und Vertragsdaten",
  "…mit escaptem Alias-Trenner in der Tabelle",
  "Berichte entstehen im Import: ein Monat, Quartal und Jahr je Periode mit Buchungen",
  "Dimensions-Notizen entstehen im Import: je Kategorie mit Buchungen eine Notiz, dazu Tx-Typen",
  "Regel-Notizen bekommen im Import ihren Rumpf: Regel-Übersicht im Marker-Block, Frontmatter unberührt",
  "Sparziel-Notiz entsteht aus sparziele.yaml: Frontmatter, Kalkulation und Konto-Verweis",
  "Wikilink in der Frontmatter-Liste ist ein echter Link (Gegenprobe: roh ist er keiner)",
  "Import-Report entsteht neben dem Journal: Zusammenfassung, Validierung und Konto-Notes",
  "Zweiter Lauf lässt Konto-Notizen byte-gleich",
  "…und die Eröffnungsbilanz ebenso",
  "…und die Berichte ebenso",
  "…und die Dimensions-Notizen ebenso",
  "…und die Regel-Notizen ebenso",
  "…und die Sparziel-Notizen ebenso",
  "…und der Import-Report ebenso",
  "Import-Modal liest die Konten aus konten.yaml",
  "CSV-Vorschau zählt neu und Duplikate",
  CSV_ZURUECK_PUNKT,
  KONTONUMMER_PUNKT,
  MANDAT_PUNKT,
  "Regel anlegen sichert als Lauf; alte Schnappschüsse bleiben liegen; „Zurückholen“ nimmt die neue Regel wieder weg",
  "Tab Regeln: Konflikte und unvollständige oben, Gruppen nach Konto mit Trefferzahl, veraltete getrennt",
  "Regel bearbeiten: „Abbrechen“ schreibt nichts, Bestätigen ändert die Notiz und zeigt den Neuaufbau-Hinweis",
  "Zusammenführen (als veraltet markieren): Muster wird Alias, Zurückholen byte-gleich",
  "Zusammenführen (löschen): Muster wird Alias, Zurückholen byte-gleich",
  "Zusammenführen (archivieren): Quelle im Archivordner und veraltet, Zurückholen byte-gleich",
  "Konto umbenennen: „Abbrechen“ schreibt nichts, Bestätigen ändert alle Regeln des Kontos",
  "Veraltete Regeln: „Abbrechen“ schreibt nichts, „Alle löschen“ lässt fremde Notizen stehen, Zurückholen byte-gleich",
  EINSTELLUNGEN_PUNKT,
  OHNE_ASCII_PUNKT,
  SCHREIBWEISEN_PUNKT,
  SCHMAL_PUNKT,
  "Veraltete Regeln: „Alle archivieren“ verschiebt, Zurückholen byte-gleich",
  "Zusammenführen (archivieren), Notizen verweisen absolut: Obsidian zieht nach, Zurückholen byte-gleich, kein Folgedialog",
  "Veraltete Regeln archivieren, Notizen verweisen absolut: Obsidian zieht nach, Zurückholen byte-gleich, kein Folgedialog",
  "Kategorien — Zeitrahmen schränkt ein und reist in den Ledger-Filter",
  "Neuaufbau fragt vorher; „Abbrechen“ schreibt nichts",
] as const;

const bilanz = createBilanz({ punkte: PUNKTE });
const { record, unmeasured } = bilanz;

/**
 * Momentaufnahme einer Konto-Notiz: genau die Teile, die der Import NICHT anfassen darf.
 *
 * `saldo_eur` gehört bewusst NICHT hierher: es ist das eine importer-verwaltete Feld
 * (`kontoNotes.ts` schreibt es bei jedem Lauf aus den Buchungen neu), kein
 * Nutzer-Besitz. Vorher/Nachher dieses EINEN Laufs zu vergleichen hätte bei
 * funktionierenden CSVs immer rot gemeldet — ein Fixture, das den CSV-Import
 * überhaupt erst prüfbar machte, deckte genau das auf (2026-09-16). Seine
 * Stabilität über zwei IDENTISCHE Läufe prüft stattdessen der Byte-Vergleich im
 * Idempotenz-Abschnitt unten mit.
 */
interface NoteSnapshot {
  path: string;
  anfangssaldo: string | null;
  created: string | null;
  /** Alles ab „## 📌 Notizen" — der Bereich, der dem Nutzer gehört. */
  userSection: string | null;
  /** Frontmatter-Schlüssel, die weder Importer- noch Standardfelder sind. */
  fremdeFelder: Record<string, string>;
  full: string;
}

const FM_FIELD = (text: string, key: string): string | null => {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(text);
  return match?.[1]?.trim() ?? null;
};

/** Der Teil unterhalb des END-Markers; `null`, wenn es keinen gibt. */
function userSectionOf(text: string): string | null {
  const cut = text.indexOf("<!-- END: AUTO-GENERATED -->");
  return cut === -1 ? null : text.slice(cut);
}

/** Frontmatter-Felder, die der Importer nicht kennt — die müssen alle überleben. */
function fremdeFelderOf(text: string): Record<string, string> {
  const bekannt = new Set([
    "saldo_eur", "saldo_stand_am", "updated", "anfangssaldo_eur",
    "anfangssaldo_stand_am", "created",
  ]);
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const kv = /^([A-Za-z0-9_][\w .-]*?):[ \t](.+)$/.exec(line);
    if (kv?.[1] && kv[2] && !bekannt.has(kv[1])) out[kv[1]] = kv[2];
  }
  return out;
}

async function readNote(cdp: Cdp, path: string): Promise<string | null> {
  return cdp.evaluate<string | null>(`
    const file = app.vault.getAbstractFileByPath(${JSON.stringify(path)});
    if (!file) return null;
    return await app.vault.read(file);
  `);
}

async function snapshot(cdp: Cdp, path: string): Promise<NoteSnapshot | null> {
  const full = await readNote(cdp, path);
  if (full === null) return null;
  return {
    path,
    anfangssaldo: FM_FIELD(full, "anfangssaldo_eur"),
    created: FM_FIELD(full, "created"),
    userSection: userSectionOf(full),
    fremdeFelder: fremdeFelderOf(full),
    full,
  };
}

/**
 * Vault-relativer Pfad des Finanzordners, aus den Plugin-Einstellungen.
 *
 * Das Feld heißt im Plugin `pluginData`; `settings` ist der verbreitetere Name und bleibt
 * als zweiter Versuch stehen. Ein Treiber, der nur einen Namen kennt, meldet bei einer
 * Umbenennung „nicht konfiguriert" statt „Feld heißt jetzt anders" — und schickt die
 * Suche in die Einstellungen statt in den Quelltext.
 *
 * Ist keiner gesetzt (frisch gebauter Vault: `buildVault` löscht `data.json` für den
 * Auslieferungszustand), stellt der Treiber den Ordner des Fixtures ein und lädt das Plugin
 * neu — ein gesetzter Wert ist kein hergestellter Zustand.
 */
async function financeRoot(cdp: Cdp): Promise<string> {
  const lesen = (): Promise<string> =>
    cdp.evaluate<string>(`
      const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return plugin?.pluginData?.financeRoot ?? plugin?.settings?.financeRoot ?? "";
    `);
  let root = await lesen();
  if (!root) {
    await cdp.evaluate(`
      const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      const alt = (await plugin.loadData()) ?? {};
      await plugin.saveData({ ...alt, financeRoot: ${JSON.stringify(FINANZORDNER)} });
      await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
      await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
      return true;
    `);
    root = (await pollUntil<string>(cdp, `
      const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return plugin?.pluginData?.financeRoot || null;
    `, 15_000)) ?? "";
  }
  if (!root) {
    const felder = await cdp.evaluate<string>(`
      const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return Object.keys(plugin ?? {}).join(", ");
    `);
    throw new Error(`Kein financeRoot gefunden. Felder der Plugin-Instanz: ${felder}`);
  }
  return root;
}

/** Rettungskopie neben den Vault legen. Das `finally` läuft bei Ctrl-C nicht mehr. */
function backup(vaultBase: string, root: string): string {
  const stamp = execFileSync("date", ["+%Y%m%d-%H%M%S"]).toString().trim();
  const ziel = `${vaultBase}/${root}/.smoke-backup-${stamp}`;
  execFileSync("mkdir", ["-p", ziel]);
  for (const ordner of ["10-Konten", "20-Verträge", "Ledger"]) {
    try {
      execFileSync("cp", ["-R", `${vaultBase}/${root}/${ordner}`, ziel], { stdio: "ignore" });
    } catch {
      // Ordner fehlt — kein Grund, den Lauf abzubrechen.
    }
  }
  return ziel;
}

/**
 * Den Import über die Befehlspalette auslösen und auf die Meldung warten.
 *
 * Die alten Meldungen werden vorher entfernt: sonst liest der zweite Lauf die Meldung des
 * ersten und der Idempotenz-Punkt wäre grün, ohne je gemessen zu haben.
 */
/** Klickt in der Rückfrage (Kit-Baustein confirm) auf „Bestätigen“ (rechts) oder „Abbrechen“ (links). */
async function antworteRueckfrage(cdp: Cdp, bestaetigen: boolean): Promise<boolean> {
  const da = await pollUntil<boolean>(cdp, `return document.querySelector(".modal-container .modal-button-container button") ? true : null;`, 10_000, 200);
  if (!da) return false;
  await cdp.evaluate(`
    const knoepfe = document.querySelectorAll(".modal-container .modal-button-container button");
    knoepfe[${bestaetigen ? "knoepfe.length - 1" : "0"}].click();
    return true;
  `);
  return true;
}

async function runImport(cdp: Cdp): Promise<string> {
  await clearNotices(cdp);
  await cdp.evaluate(`
    app.commands.executeCommandById(${JSON.stringify(COMMAND_ID)});
    return true;
  `);
  // Seit Welle 22 fragt der Neuaufbau vorher (Überschreiben ohne Rückfrage war der Inventur-Befund).
  if (!(await antworteRueckfrage(cdp, true))) throw new Error("Die Rückfrage vor dem Neuaufbau erschien nicht.");
  const meldung = await pollUntil<string>(
    cdp,
    `
      const text = [...document.querySelectorAll(".notice")]
        .map((n) => n.textContent.trim())
        .join(" | ");
      return /Buchungen|transactions|fehlgeschlagen|failed|CSVs/i.test(text) ? text : null;
    `,
    120_000,
  );
  if (meldung === null) {
    throw new Error("Import meldete sich binnen 120 s nicht — lief er überhaupt?");
  }
  return meldung;
}

// ---------------------------------------------------------------------------------------------
// Aufräumen: Zustand, den der Treiber anlegt, geht VOR dem Lauf zurück (ein `finally` erreicht
// einen Abbruch nicht — Dach-Befund 2026-10-01).
// ---------------------------------------------------------------------------------------------

/** Alle Dateien eines Vault-Ordners (nicht rekursiv) per Adapter, damit auch Punktordner sichtbar sind. */
async function listeDateien(cdp: Cdp, ordner: string): Promise<string[]> {
  return cdp.evaluate<string[]>(`
    const dir = ${JSON.stringify(ordner)};
    if (!(await app.vault.adapter.exists(dir))) return [];
    return (await app.vault.adapter.list(dir)).files.sort();
  `);
}

/** Regel-Notizen mit dem Smoke-Konto — Reste eines abgebrochenen Laufs oder der eigenen Anlage. */
async function smokeRegeln(cdp: Cdp, root: string): Promise<string[]> {
  const dateien = await listeDateien(cdp, `${root}/55-Categorizer-Rules`);
  const treffer: string[] = [];
  for (const pfad of dateien) {
    const text = await cdp.evaluate<string>(
      `return await app.vault.adapter.read(${JSON.stringify(pfad)});`,
    );
    if (text.includes(SMOKE_KONTO)) treffer.push(pfad);
  }
  return treffer;
}

async function raeumeSchnappschuesse(cdp: Cdp, root: string): Promise<void> {
  await cdp.evaluate(`
    const dir = ${JSON.stringify(`${root}/.fl-snapshots`)};
    if (await app.vault.adapter.exists(dir)) {
      for (const f of (await app.vault.adapter.list(dir)).files) await app.vault.adapter.remove(f);
    }
    return true;
  `);
}

/** `konten.yaml` zurückstellen, falls die Gegenprobe des Modal-Punkts abgebrochen wurde. */
async function stelleKontenWiederHer(cdp: Cdp, root: string): Promise<void> {
  await cdp.evaluate(`
    const a = app.vault.adapter;
    const weg = ${JSON.stringify(`${root}/${KONTEN_WEG}`)};
    const da = ${JSON.stringify(`${root}/${KONTEN_NAME}`)};
    if ((await a.exists(weg)) && !(await a.exists(da))) await a.rename(weg, da);
    return true;
  `);
}

async function schliesseModale(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    for (const b of document.querySelectorAll(".modal-container .modal-header-button, .modal-container .modal-close-button")) b.click();
    return true;
  `);
  const zu = await pollUntil(cdp, `return document.querySelector(".modal-container") ? null : true;`, 5000, 200);
  // Ein Modal, das sich nicht schließen lässt, würde jeden folgenden Prüfpunkt auf seinen Inhalt
  // lesen lassen — also lieber laut abbrechen als aus dem falschen Modal messen.
  if (!zu) throw new Error("Ein Modal ließ sich nicht schließen (.modal-header-button).");
}

/** Notizen, die der Import angelegt hat (Berichte, Dimensions-Notizen), entfernen — sie sind erzeugt, nie Nutzer-Besitz dieses Vaults. */
async function raeumeErzeugte(cdp: Cdp, root: string): Promise<number> {
  let n = 0;
  for (const { ordner } of [...BERICHT_ORDNER, ...DIMENSION_ORDNER, ...SPARZIEL_ORDNER]) {
    for (const pfad of (await listeDateien(cdp, `${root}/${ordner}`)).filter((f) => f.endsWith(".md"))) {
      await cdp.evaluate(`await app.vault.adapter.remove(${JSON.stringify(pfad)}); return true;`);
      n++;
    }
  }
  const report = `${root}/Ledger/import_report.md`;
  if (await cdp.evaluate<boolean>(`return await app.vault.adapter.exists(${JSON.stringify(report)});`)) {
    await cdp.evaluate(`await app.vault.adapter.remove(${JSON.stringify(report)}); return true;`);
    n++;
  }
  return n;
}

/** Alle Notizen der genannten Ordner samt Text, nach Pfad. */
async function leseOrdner(cdp: Cdp, root: string, ordnerListe: ReadonlyArray<{ ordner: string }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const { ordner } of ordnerListe) {
    for (const pfad of (await listeDateien(cdp, `${root}/${ordner}`)).filter((f) => f.endsWith(".md"))) {
      out.set(pfad, (await cdp.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(pfad)});`)));
    }
  }
  return out;
}

const leseBerichte = (cdp: Cdp, root: string): Promise<Map<string, string>> => leseOrdner(cdp, root, BERICHT_ORDNER);
const leseDimensionen = (cdp: Cdp, root: string): Promise<Map<string, string>> => leseOrdner(cdp, root, DIMENSION_ORDNER);

async function raeumeAuf(cdp: Cdp, root: string): Promise<string[]> {
  const log: string[] = [];
  await schliesseModale(cdp);
  await stelleKontenWiederHer(cdp, root);
  const erzeugte = await raeumeErzeugte(cdp, root);
  if (erzeugte > 0) log.push(`${erzeugte} erzeugte Notiz(en) entfernt`);
  const regeln = await smokeRegeln(cdp, root);
  for (const pfad of regeln) {
    await cdp.evaluate(`await app.vault.adapter.remove(${JSON.stringify(pfad)}); return true;`);
    log.push(`Smoke-Regel entfernt: ${pfad}`);
  }
  const snaps = await listeDateien(cdp, `${root}/.fl-snapshots`);
  if (snaps.length > 0) log.push(`${snaps.length} Schnappschuss-Datei(en) entfernt`);
  await raeumeSchnappschuesse(cdp, root);
  return log;
}

// ---------------------------------------------------------------------------------------------
// Prüfpunkte der drei node-freien Pfade
// ---------------------------------------------------------------------------------------------

/** Öffnet das Import-Modal und meldet, was es zeigt: Formular, Fehlertext oder (nach Frist) nichts. */
async function oeffneImportModal(cdp: Cdp): Promise<"formular" | "fehler" | null> {
  await schliesseModale(cdp);
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(IMPORT_COMMAND_ID)}); return true;`);
  return pollUntil<"formular" | "fehler">(
    cdp,
    `
      const m = document.querySelector(".finance-import-csv-modal");
      if (!m) return null;
      if (m.querySelector("input[type=file]")) return "formular";
      if (m.querySelector(".fl-error")) return "fehler";
      return null;
    `,
    15_000,
    300,
  );
}

/** Legt eine CSV (Inhalt, Name) ins Datei-Feld des offenen Modals, wählt das Konto und fährt die Vorschau. */
async function vorschau(cdp: Cdp, name: string, text: string): Promise<{ neu: number; dup: number } | null> {
  await cdp.evaluate(`
    const m = document.querySelector(".finance-import-csv-modal");
    const input = m.querySelector("input[type=file]");
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, { type: "text/csv" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `);
  const dropdown = await pollUntil<boolean>(
    cdp,
    `return document.querySelector(".finance-import-csv-files select") ? true : null;`,
    5000,
    200,
  );
  if (!dropdown) return null;
  await cdp.evaluate(`
    const sel = document.querySelector(".finance-import-csv-files select");
    sel.value = ${JSON.stringify(KONTO_ID)};
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `);
  await clearNotices(cdp);
  const geklickt = await clickReal(
    cdp,
    `[...document.querySelectorAll(".finance-import-csv-modal button")].find((b) => /anti-dup|Anti-Duplikat/i.test(b.textContent))`,
  );
  if (!geklickt) return null;
  const zeile = await pollUntil<string>(
    cdp,
    `
      const t = document.querySelector(".finance-import-csv-preview")?.textContent ?? "";
      return /\\d+ (new|neu) \\/ \\d+ (dup|Duplikate)/.test(t) ? t : null;
    `,
    20_000,
    300,
  );
  if (zeile === null) return null;
  const m = /(\d+) (?:new|neu) \/ (\d+) (?:dup|Duplikate)/.exec(zeile);
  return m ? { neu: Number(m[1]), dup: Number(m[2]) } : null;
}

/**
 * Plugin aus- und einschalten. `state/konten.ts` hält die gelesene Konfiguration im Modulspeicher
 * („einmal gelesen und gemerkt"); erst `onload` verwirft sie. Wer `konten.yaml` ändert und das
 * Modal öffnet, ohne neu zu laden, liest den Speicher statt der Datei — und die Gegenprobe wäre
 * grün, ohne je gemessen zu haben.
 */
async function ladePluginNeu(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
    await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
    return true;
  `);
  const da = await pollUntil<boolean>(
    cdp,
    `return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}] && app.commands.commands[${JSON.stringify(IMPORT_COMMAND_ID)}] ? true : null;`,
    15_000,
    300,
  );
  if (!da) throw new Error("Plugin ließ sich nicht neu laden.");
}

async function pruefeKontenModal(cdp: Cdp, root: string): Promise<void> {
  await ladePluginNeu(cdp);
  const mitKonten = await oeffneImportModal(cdp);
  if (mitKonten === null) throw new Vorbedingung("Import-Modal öffnet sich nicht (Befehl finance-import-csv)");
  // Gegenprobe: ohne konten.yaml MUSS das Modal den Ladefehler zeigen — sonst läse es die Konten
  // nicht aus der Datei und der grüne Fall belegte nichts.
  await schliesseModale(cdp);
  await cdp.evaluate(`
    await app.vault.adapter.rename(${JSON.stringify(`${root}/${KONTEN_NAME}`)}, ${JSON.stringify(`${root}/${KONTEN_WEG}`)});
    return true;
  `);
  let ohneKonten: "formular" | "fehler" | null;
  try {
    await ladePluginNeu(cdp);
    ohneKonten = await oeffneImportModal(cdp);
  } finally {
    await schliesseModale(cdp);
    await stelleKontenWiederHer(cdp, root);
    await ladePluginNeu(cdp);
  }
  const ok = mitKonten === "formular" && ohneKonten === "fehler";
  record(
    "Import-Modal liest die Konten aus konten.yaml",
    ok,
    ok
      ? "mit Datei: Formular · ohne Datei: Ladefehler (Gegenprobe)"
      : `mit Datei: ${mitKonten} · ohne Datei: ${ohneKonten ?? "nichts"}`,
  );
}

async function pruefeVorschau(cdp: Cdp, root: string): Promise<void> {
  const csvName = "2026-08-31-ME00000001-camt52v8.CSV";
  const csv = await readNote(cdp, `${root}/Umsätze/${csvName}`);
  if (csv === null) throw new Vorbedingung(`Fixture-CSV fehlt: ${root}/Umsätze/${csvName}`);
  const zeilen = csv.split(/\r?\n/).filter((z) => z.trim() !== "").length - 1;
  if (zeilen < 2) throw new Vorbedingung("Fixture-CSV trägt weniger als zwei Buchungen");

  const modal = await oeffneImportModal(cdp);
  if (modal !== "formular") throw new Vorbedingung(`Import-Modal zeigt kein Formular (${modal ?? "nichts"})`);
  try {
    // Gleichnamige Datei: sie bleibt aus dem Vergleich, also alles neu, keine Duplikate.
    const gleich = await vorschau(cdp, csvName, csv);
    // Gegenprobe: derselbe Inhalt unter anderem Namen MUSS als Duplikat erkannt werden.
    const kopie = await vorschau(cdp, `Kopie-${csvName}`, csv);
    if (gleich === null || kopie === null) {
      throw new Vorbedingung("Vorschau lieferte keine Zahlen (Zeile fehlt im Modal)");
    }
    const ok = gleich.neu === zeilen && gleich.dup === 0 && kopie.neu === 0 && kopie.dup === zeilen;
    record(
      "CSV-Vorschau zählt neu und Duplikate",
      ok,
      `gleichnamig ${gleich.neu} neu / ${gleich.dup} Dup · Kopie ${kopie.neu} neu / ${kopie.dup} Dup · Soll ${zeilen} Buchungen`,
    );
  } finally {
    await schliesseModale(cdp);
  }
}

/**
 * Zwei Buchungen aus einer eigenen CSV, ein Import, zwei Punkte: ein Konto, das nicht in `konten.yaml` steht und dessen Nummer wie ein Link aussieht, und eine
 * Mandatsreferenz mit Doppelpunkt. Die Eigenschaften liest Obsidian selbst (`metadataCache`), der Text der Notiz sagt nicht, ob sie lesbar sind.
 */
async function pruefeBankText(cdp: Cdp, root: string): Promise<void> {
  const vorlage = await readNote(cdp, `${root}/Umsätze/2026-08-31-ME00000001-camt52v8.CSV`);
  const kopf = vorlage?.split(/\r?\n/)[0];
  if (!kopf) throw new Vorbedingung("Fixture-CSV fehlt");
  const pfad = `${root}/Umsätze/gui-smoke-text-camt52v8.CSV`;
  const mandat = `${root}/50-Mandate/gsmoke__1.md`;
  const zeileCsv = (konto: string, referenz: string, betrag: string): string => `${konto};02.08.26;02.08.26;LASTSCHRIFT;Stromabschlag;;${referenz};;;;;Acme Power;;;${betrag};EUR;Umsatz gebucht`;
  const entferne = (): Promise<boolean> => cdp.evaluate<boolean>(`
    for (const p of ${JSON.stringify([pfad, mandat])}) if (await app.vault.adapter.exists(p)) await app.vault.adapter.remove(p);
    return true;
  `);
  await entferne();
  try {
    const csv = [kopf, zeileCsv("GSMOKE [[gui-smoke]]", "", "-11,11"), zeileCsv("GB00ACME00000001", "GSMOKE: 1", "-12,12")].join("\r\n");
    await cdp.evaluate(`await app.vault.adapter.write(${JSON.stringify(pfad)}, ${JSON.stringify(csv)}); return true;`);
    await runImport(cdp);
    const report = (await readNote(cdp, `${root}/Ledger/import_report.md`)) ?? "";
    const zeilen = report.split("\n").filter((z) => z.startsWith("| `GSMOKE"));
    record(KONTONUMMER_PUNKT, zeilen.length === 2 && zeilen.every((z) => !z.includes("[[")), zeilen.join(" · ") || "keine Zeile mit dem Konto");
    // Erst wenn Obsidian die Notiz gelesen hat (Abschnitte im Cache), sagt ein fehlender Titel etwas über die Eigenschaften.
    const gelesen = await pollUntil<{ titel: string }>(cdp, `
      const f = app.vault.getAbstractFileByPath(${JSON.stringify(mandat)});
      const c = f && app.metadataCache.getFileCache(f);
      return c?.sections?.length ? { titel: String(c.frontmatter?.title ?? "") } : null;
    `, 15_000, 300);
    if (gelesen === null) unmeasured(MANDAT_PUNKT, `${mandat} fehlt oder steht nicht im Cache`);
    else record(MANDAT_PUNKT, gelesen.titel === "Mandat GSMOKE: 1", gelesen.titel === "" ? "Obsidian liest keinen Titel" : `Titel „${gelesen.titel}“`);
  } finally {
    await entferne();
    // Journal und Notizen stehen wieder auf dem Bestand ohne die Probe-CSV.
    await runImport(cdp);
    await clearNotices(cdp);
  }
}

/**
 * Eine Umsatz-CSV mit BOM über den Import-Dialog ersetzen, dann über den Befehl die gesicherte Fassung zurückholen. Verglichen werden
 * die Bytes: ein Weg über Text verlöre das BOM, ohne dass ein Vergleich der Zeilen es merkte.
 */
async function pruefeCsvZurueck(cdp: Cdp, root: string): Promise<void> {
  const vorlage = await readNote(cdp, `${root}/Umsätze/2026-08-31-ME00000001-camt52v8.CSV`);
  if (vorlage === null) throw new Vorbedingung("Fixture-CSV fehlt");
  const name = "gui-smoke-bom-camt52v8.CSV";
  const pfad = `${root}/Umsätze/${name}`;
  const alt = vorlage.replace(/^﻿/, "");
  // Die neue Fassung hat eine Zeile weniger und kein BOM.
  const neu = alt.split(/\r?\n/).filter((z) => z.trim() !== "").slice(0, -1).join("\r\n");
  const original = [0xef, 0xbb, 0xbf, ...new TextEncoder().encode(alt)];
  const bytes = (): Promise<number[]> => cdp.evaluate<number[]>(`return [...new Uint8Array(await app.vault.adapter.readBinary(${JSON.stringify(pfad)}))];`);
  const gleich = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
  const staende = `app.vault.configDir + "/plugins/${PLUGIN_ID}/snapshots/by-file/" + ${JSON.stringify(pfad)}`;
  const aufraeumen = async (): Promise<void> => {
    await schliesseModale(cdp);
    await cdp.evaluate(`
      const a = app.vault.adapter;
      if (await a.exists(${JSON.stringify(pfad)})) await a.remove(${JSON.stringify(pfad)});
      if (await a.exists(${staende})) await a.rmdir(${staende}, true);
      return true;
    `);
  };
  await aufraeumen();
  try {
    await cdp.evaluate(`await app.vault.adapter.writeBinary(${JSON.stringify(pfad)}, new Uint8Array(${JSON.stringify(original)}).buffer); return true;`);
    if ((await oeffneImportModal(cdp)) !== "formular") throw new Vorbedingung("Import-Modal zeigt kein Formular");
    if ((await vorschau(cdp, name, neu)) === null) throw new Vorbedingung("Vorschau lieferte keine Zahlen");
    await clearNotices(cdp);
    await cdp.evaluate(`document.querySelector(".finance-import-csv-modal button.mod-cta.fl-grow").click(); return true;`);
    if (!(await antworteRueckfrage(cdp, true))) throw new Vorbedingung("Keine Rückfrage vor dem Ersetzen");
    const erwartet = [...new TextEncoder().encode(neu)];
    let ersetzt = false;
    for (let i = 0; i < 50 && !ersetzt; i++) {
      await new Promise((r) => setTimeout(r, 300));
      ersetzt = gleich(await bytes(), erwartet);
    }
    if (!ersetzt) throw new Vorbedingung("Der Import hat die CSV nicht ersetzt");
    // Der Import baut danach neu auf; erst abwarten, dann schließen.
    await new Promise((r) => setTimeout(r, 3000));
    await schliesseModale(cdp);
    await cdp.evaluate(`app.commands.executeCommandById("${PLUGIN_ID}:restore-statement-csv"); await new Promise((r) => setTimeout(r, 1500)); return true;`);
    // Haben mehrere CSVs frühere Fassungen, fragt der Befehl zuerst, welche.
    await cdp.evaluate(`
      [...document.querySelectorAll(".prompt .suggestion-item")].find((z) => z.textContent === ${JSON.stringify(name)})?.click();
      return true;
    `);
    if (!(await pollUntil<boolean>(cdp, `return document.querySelector(".modal-container .okit-vlist-row") ? true : null;`, 10_000, 300))) {
      throw new Vorbedingung("Der Dialog der früheren Fassungen zeigt keinen Stand");
    }
    await cdp.evaluate(`document.querySelector(".modal-container .okit-vlist-row").click(); return true;`);
    if (!(await pollUntil<boolean>(cdp, `return document.querySelector(".modal-container .okit-snap-action") ? true : null;`, 10_000, 300))) {
      throw new Vorbedingung("Der Stand zeigt keinen Knopf zum Zurückholen");
    }
    await cdp.evaluate(`document.querySelector(".modal-container .okit-snap-action").click(); return true;`);
    let nachher = await bytes();
    for (let i = 0; i < 30 && !gleich(nachher, original); i++) {
      await new Promise((r) => setTimeout(r, 300));
      nachher = await bytes();
    }
    record(CSV_ZURUECK_PUNKT, gleich(nachher, original), `${original.length} Bytes vorher, ${nachher.length} nach dem Zurückholen, BOM ${nachher[0] === 0xef ? "da" : "FEHLT"}`);
  } finally {
    await aufraeumen();
    // Journal und Notizen stehen wieder auf dem Bestand ohne die Probe-CSV.
    await runImport(cdp);
    // Die Meldung des Neuaufbaus bleibt 20 s stehen und läge sonst über dem Klickziel des nächsten Punkts.
    await clearNotices(cdp);
  }
}

/**
 * Kategorien-Tab: der Zeitrahmen. Gemessen wird an den Beträgen im DOM, nicht am Vorhandensein der
 * Felder: (1) ein leerer Zeitrahmen zeigt keine Beträge mehr, (2) der Tag der ersten Buchung zeigt einen
 * kleineren oder gleich großen Betrag als „Gesamter Zeitraum“ und mindestens eine Zeile, (3) der Klick auf
 * eine Kategorie nimmt den Zeitrahmen in den Ledger-Filter mit.
 */
async function pruefeKategorien(cdp: Cdp, root: string): Promise<void> {
  const NAME = "Kategorien — Zeitrahmen schränkt ein und reist in den Ledger-Filter";
  const journal = await readNote(cdp, `${root}/Ledger/journal.ledger`);
  // Das Kategorien-Panel steht auf „Ausgaben“: der Tag muss eine Buchung mit einem Konto unter Expenses: tragen (der erste Tag des Journals ist das Gehalt und zeigt dort „No data“; gemessen 2026-11-18, Obsidian 1.15.1).
  const ersterTag = journal === null ? null : /^(\d{4}-\d{2}-\d{2})[^\n]*\n(?:[ \t]+[^\n]*\n)*?[ \t]+Expenses:/m.exec(journal)?.[1] ?? null;
  if (ersterTag === null) throw new Vorbedingung("Kein Tag mit einer Ausgaben-Buchung im journal.ledger gefunden");

  await cdp.evaluate(`await app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:open-category-overview`)}); return true;`);
  const da = await pollUntil<boolean>(cdp, `return !!document.querySelector(".fl-range-bar select") && document.querySelectorAll(".fl-table tbody tr").length > 0;`, 10_000);
  if (!da) throw new Vorbedingung("Kategorien-Tab mit Zeitrahmen-Leiste nicht erreicht");

  const messung = await cdp.evaluate<{ alle: number[]; leer: number; tag: number[]; zeilenTag: number; ledgerVon: string; ledgerBis: string } | { fehlt: string }>(`
    // Der Hub hält alle Tabs gemountet: nur die Tabelle des Kategorien-Panels zählt (das Panel, das die Leiste trägt).
    const panel = document.querySelector(".fl-range-bar")?.closest(".fl-view");
    if (!panel) return { fehlt: "Panel: .fl-range-bar hat keinen Vorfahren .fl-view" };
    // Die Buchungszahl der obersten Zeile (3. Spalte, ganze Zahl) statt des Betrags: Betragsformat und
    // Tausendertrennzeichen hängen an der Sprache, die Zahl der Buchungen nicht.
    const geld = () => {
      const erste = panel.querySelector(".fl-table tbody tr");
      const zelle = erste ? erste.querySelectorAll("td")[2] : null;
      return zelle ? [Number((zelle.textContent ?? "").replace(/\\D/g, "")) || 0] : [];
    };
    const warte = (ms) => new Promise((r) => setTimeout(r, ms));
    const von = panel.querySelector(".fl-range-bar input[type=date]");
    const bis = panel.querySelectorAll(".fl-range-bar input[type=date]")[1];
    if (!von || !bis) return { fehlt: ".fl-range-bar input[type=date]: " + panel.querySelectorAll(".fl-range-bar input[type=date]").length + " gefunden, Felder der Leiste: " + Array.from(panel.querySelectorAll(".fl-range-bar input, .fl-range-bar select")).map((e) => e.tagName + ":" + (e.getAttribute("type") ?? "")).join(",") };
    const setze = async (v, b) => {
      for (const [el, x] of [[von, v], [bis, b]]) { el.value = x; el.dispatchEvent(new Event("input", { bubbles: true })); }
      await warte(300);
    };
    const alle = geld();
    await setze("2000-01-01", "2000-01-02");
    const leer = geld().length;
    await setze(${JSON.stringify(ersterTag)}, ${JSON.stringify(ersterTag)});
    const tag = geld();
    const zeilenTag = panel.querySelectorAll(".fl-table tbody tr").length;
    const link = panel.querySelector(".fl-table .fl-link-affordance");
    if (!link) return { fehlt: ".fl-table .fl-link-affordance: 0 gefunden; Kategoriezeile: " + (panel.querySelector(".fl-table tbody tr")?.innerHTML ?? "keine").slice(0, 400) };
    link.click();
    await warte(800);
    const felder = Array.from(document.querySelectorAll(".ledger-filter-bar input[type=date]"));
    return { alle, leer, tag, zeilenTag, ledgerVon: felder[0]?.value ?? "", ledgerBis: felder[1]?.value ?? "" };
  `);
  if ("fehlt" in messung) throw new Vorbedingung(`Zeitrahmen-Felder oder Kategoriezeile nicht im DOM — ${messung.fehlt}`);
  // Der Klick hat im localStorage des Profils einen Datumsfilter hinterlassen — zurücksetzen, sonst erbt ihn
  // der nächste Lauf (das Hero der README-Bilder zeigte danach eine leere Tabelle).
  await cdp.evaluate(`
    app.saveLocalStorage("finance:filterState", JSON.stringify({ dateFrom: "", dateTo: "", counterparty: "", account: "", tags: "" }));
    return true;
  `);
  const summe = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
  const ok =
    messung.leer === 0 &&
    messung.zeilenTag > 0 &&
    summe(messung.tag) > 0 &&
    summe(messung.tag) <= summe(messung.alle) &&
    messung.ledgerVon === ersterTag &&
    messung.ledgerBis === ersterTag;
  record(
    NAME,
    ok,
    `leer: ${messung.leer} Zeilen mit Zahl; Tag ${ersterTag}: ${messung.zeilenTag} Zeilen, ${summe(messung.tag)} von ${summe(messung.alle)} Buchungen in der obersten Zeile; Ledger-Filter ${messung.ledgerVon}…${messung.ledgerBis}`,
  );
}

/** Der Neuaufbau fragt, und „Abbrechen“ lässt Journal und Meldungen unberührt. */
async function pruefeRueckfrage(cdp: Cdp, root: string): Promise<void> {
  const journalVorher = await readNote(cdp, `${root}/Ledger/journal.ledger`);
  await clearNotices(cdp);
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(COMMAND_ID)}); return true;`);
  const frage = await cdp.evaluate<{ da: boolean; titel: string }>(`
    await new Promise((r) => setTimeout(r, 800));
    const modal = document.querySelector(".modal-container");
    return { da: !!modal, titel: modal?.querySelector(".modal-title")?.textContent ?? "" };
  `);
  const geklickt = frage.da ? await antworteRueckfrage(cdp, false) : false;
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 1500)); return true;`);
  const danach = await cdp.evaluate<{ modal: boolean; meldungen: string }>(`
    return {
      modal: !!document.querySelector(".modal-container"),
      meldungen: [...document.querySelectorAll(".notice")].map((n) => n.textContent.trim()).join(" | "),
    };
  `);
  const journalNachher = await readNote(cdp, `${root}/Ledger/journal.ledger`);
  record(
    "Neuaufbau fragt vorher; „Abbrechen“ schreibt nichts",
    frage.da && geklickt && !danach.modal && !/Buchungen|transactions|Rebuilding|neu aufgebaut/i.test(danach.meldungen) && journalNachher === journalVorher,
    `Frage „${frage.titel}“, nach Abbrechen: Modal ${danach.modal ? "noch offen" : "zu"}, Meldungen „${danach.meldungen.slice(0, 80)}“, Journal ${journalNachher === journalVorher ? "byte-gleich" : "GEÄNDERT"}`,
  );
}

async function pruefeSchnappschuss(cdp: Cdp, root: string): Promise<void> {
  const regelOrdner = `${root}/55-Categorizer-Rules`;
  const snapOrdner = `${root}/.fl-snapshots`;
  await raeumeSchnappschuesse(cdp, root);

  // Bestand: zehn gültige Schnappschüsse der letzten Minuten (alle am heutigen Tag, mehr als die
  // Staffel „heute" = 6 behält) plus drei Dateien, die einen Stempel im Namen tragen, aber keinen
  // Namen der Form `rules-<Stempel>.json` — die rotiert nichts, sie bleiben liegen.
  const jetzt = Date.now();
  const gueltig: string[] = [];
  const fremd: string[] = [];
  const seed = await cdp.evaluate<{ gueltig: string[]; fremd: string[] }>(`
    const a = app.vault.adapter;
    const dir = ${JSON.stringify(snapOrdner)};
    if (!(await a.exists(dir))) await a.mkdir(dir);
    const stempel = (t) => new Date(t).toISOString().replace(/[:.]/g, "-");
    const gueltig = [];
    for (let k = 1; k <= 10; k++) {
      const name = dir + "/rules-" + stempel(${jetzt} - k * 60000) + ".json";
      await a.write(name, JSON.stringify({ created: new Date(${jetzt} - k * 60000).toISOString(), folder: "seed", reason: "gui-smoke seed", files: [] }));
      gueltig.push(name);
    }
    const s = stempel(${jetzt} - 11 * 60000);
    const fremd = [dir + "/rules-" + s + ".txt", dir + "/rules-" + s + ".json.bak", dir + "/rules-" + s + " (1).json"];
    for (const f of fremd) await a.write(f, "{}");
    return { gueltig, fremd };
  `);
  gueltig.push(...seed.gueltig);
  fremd.push(...seed.fremd);

  const regelnVorher = await listeDateien(cdp, regelOrdner);
  const inhaltVorher: Record<string, string> = {};
  for (const pfad of regelnVorher) {
    inhaltVorher[pfad] = await cdp.evaluate<string>(`return await app.vault.adapter.read(${JSON.stringify(pfad)});`);
  }
  if (regelnVorher.length === 0) throw new Vorbedingung("Keine Regel-Notizen im Fixture — es gäbe keinen Vorzustand zu sichern");

  // Regel über die Oberfläche anlegen: TBC-Tab → erste Gegenpartei → „Klassifizieren" (echter Klick;
  // `/klassifizieren/i` träfe zuerst den Tab „Zu klassifizieren", deshalb exakt auf den Knopftext).
  await schliesseModale(cdp);
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(TBC_COMMAND_ID)}); return true;`);
  const knopf = `[...document.querySelectorAll("table button")].find((b) => /^(Classify|Klassifizieren)$/.test(b.textContent.trim()))`;
  const da = await pollUntil<boolean>(cdp, `return (${knopf}) ? true : null;`, 30_000, 500);
  if (!da) throw new Vorbedingung("Kein „Klassifizieren“-Knopf im TBC-Tab (nach dem Import gibt es zu klassifizierende Buchungen)");
  if (!(await clickReal(cdp, knopf))) throw new Vorbedingung("Klick auf „Klassifizieren“ erreichte den Knopf nicht");
  const modal = await pollUntil<boolean>(cdp, `return document.querySelector(".modal-container input[list]") ? true : null;`, 10_000, 300);
  if (!modal) throw new Vorbedingung("Regel-Modal öffnet sich nicht");
  await cdp.evaluate(`
    const i = document.querySelector(".modal-container input[list]");
    i.value = ${JSON.stringify(SMOKE_KONTO)};
    i.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  `);
  await clearNotices(cdp);
  const speichern = `[...document.querySelectorAll(".modal-container button")].find((b) => /^(Save rule|Regel speichern)$/.test(b.textContent.trim()))`;
  if (!(await clickReal(cdp, speichern))) throw new Vorbedingung("„Regel speichern“ ließ sich nicht klicken");
  const meldung = await pollUntil<string>(
    cdp,
    `
      const t = [...document.querySelectorAll(".notice")].map((n) => n.textContent.trim()).join(" | ");
      return /Rule saved|Regel gespeichert|Fehler|error/i.test(t) ? t : null;
    `,
    15_000,
    300,
  );
  if (meldung === null || !/Rule saved|Regel gespeichert/i.test(meldung)) {
    throw new Vorbedingung(`Regel wurde nicht gespeichert: ${meldung ?? "keine Meldung"} (${await notices(cdp)})`);
  }

  const regelnNachher = await listeDateien(cdp, regelOrdner);
  const neueRegeln = regelnNachher.filter((p) => !regelnVorher.includes(p));
  const alt = [...gueltig, ...fremd];
  const snapsNachher = await listeDateien(cdp, snapOrdner);
  const altDa = alt.filter((p) => snapsNachher.includes(p)).length;
  const zusaetzlich = snapsNachher.filter((p) => !alt.includes(p)).length;
  const laeufe = await cdp.evaluate<number>(`
    const dir = app.vault.configDir + "/plugins/${PLUGIN_ID}/snapshots/by-run";
    return (await app.vault.adapter.exists(dir)) ? (await app.vault.adapter.list(dir)).folders.length : 0;
  `);
  await oeffneRegeln(cdp);
  const geholt = await holeZurueck(cdp);
  const regelnZurueck = await listeDateien(cdp, regelOrdner);
  let gleich = regelnZurueck.join("|") === regelnVorher.join("|");
  for (const pfad of regelnVorher) {
    if ((await readNote(cdp, pfad)) !== inhaltVorher[pfad]) gleich = false;
  }
  record(
    "Regel anlegen sichert als Lauf; alte Schnappschüsse bleiben liegen; „Zurückholen“ nimmt die neue Regel wieder weg",
    neueRegeln.length === 1 && laeufe >= 1 && altDa === alt.length && zusaetzlich === 0 && geholt && gleich,
    `${neueRegeln.length} neue Regel · ${laeufe} Läufe im configDir · ${altDa}/${alt.length} alte Schnappschüsse da, ${zusaetzlich} neue im alten Ordner · Zurückholen ${geholt ? "bestätigt" : "ohne Rückfrage"}, Regel-Ordner ${gleich ? "byte-gleich zum Vorzustand" : "ABWEICHEND"}`,
  );
  await raeumeSchnappschuesse(cdp, root);
}

// ---------------------------------------------------------------------------------------------
// Tab „Regeln“: eigene Regel-Notizen mit dem Smoke-Konto (die `raeumeAuf` wieder entfernt) und eine fremde Notiz als Gegenprobe.
// ---------------------------------------------------------------------------------------------

const oberstes = `[...document.querySelectorAll(".modal-container")].pop()`;

/** Klickt im obersten Dialog den Knopf mit genau diesem Text. */
async function oben(cdp: Cdp, text: string): Promise<boolean> {
  const ok = await pollUntil<boolean>(
    cdp,
    `
      const b = [...(${oberstes}?.querySelectorAll("button") ?? [])].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
      if (!b) return null;
      b.click();
      return true;
    `,
    8000,
    200,
  );
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 500)); return true;`);
  return ok === true;
}

async function warte(cdp: Cdp, ausdruck: string, was: string): Promise<void> {
  if (!(await pollUntil<boolean>(cdp, `return (${ausdruck}) ? true : null;`, 15_000, 300))) throw new Vorbedingung(`Nicht erreicht: ${was}`);
}

const zeile = (muster: string): string => `[...document.querySelectorAll(".fl-rules-group .setting-item")].find((z) => z.querySelector(".setting-item-name")?.textContent === ${JSON.stringify(muster)})`;

async function oeffneRegeln(cdp: Cdp): Promise<void> {
  await schliesseModale(cdp);
  await clearNotices(cdp);
  await cdp.evaluate(`app.commands.executeCommandById("${PLUGIN_ID}:open-categorizer-rules"); await new Promise((r) => setTimeout(r, 1200)); return true;`);
  await warte(cdp, `document.querySelector(".fl-rules")`, "Tab Regeln");
}

/** „Frühere Stände“ aufklappen, den obersten zurückholen und die Rückfrage bestätigen. */
async function holeZurueck(cdp: Cdp): Promise<boolean> {
  await clearNotices(cdp);
  await warte(cdp, `document.querySelector(".fl-rules-history .setting-item button")`, "Frühere Stände");
  await cdp.evaluate(`
    const d = document.querySelector(".fl-rules-history");
    d.open = true;
    d.querySelector(".setting-item button").click();
    return true;
  `);
  const ok = await oben(cdp, "Restore");
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 1200)); return true;`);
  return ok;
}

const regelPfade = (root: string): { ordner: string; archiv: string; fremd: string; a: string; b: string; alt: string; halb: string; k: string } => {
  const ordner = `${root}/55-Categorizer-Rules`;
  return { ordner, archiv: `${ordner}/_Archive`, fremd: `${root}/gui-smoke-fremd.md`, a: `${ordner}/gsmoke-a.md`, b: `${ordner}/gsmoke-b.md`, alt: `${ordner}/gsmoke-alt.md`, halb: `${ordner}/gsmoke-halb.md`, k: `${ordner}/gsmoke-k.md` };
};

function regelText(muster: string, prioritaet: number, extra: { deprecated?: boolean; aliases?: string[] } = {}): string {
  const aliase = extra.aliases?.length ? `aliases:\n${extra.aliases.map((x) => `  - ${x}`).join("\n")}\n` : "aliases: []\n";
  return `---\nkategorie: categorizer-rule\npattern: ${muster}\npattern_type: substring\nledger_account: ${SMOKE_KONTO}\npriority: ${prioritaet}\ntags: []\n${aliase}notes: ""\ndeprecated: ${extra.deprecated === true}\ncreated: 2026-01-01T00:00:00\nupdated: 2026-01-01T00:00:00\n---\nGUI-Smoke.\n`;
}

async function entferneRegelProben(cdp: Cdp, root: string): Promise<void> {
  const p = regelPfade(root);
  const dateien = [...(await listeDateien(cdp, p.ordner)), ...(await listeDateien(cdp, p.archiv))].filter((f) => /\/gsmoke-[^/]*\.md$/.test(f));
  for (const f of [...dateien, p.fremd]) {
    await cdp.evaluate(`if (await app.vault.adapter.exists(${JSON.stringify(f)})) await app.vault.adapter.remove(${JSON.stringify(f)}); return true;`);
  }
}

async function legeAn(cdp: Cdp, pfad: string, text: string): Promise<void> {
  await cdp.evaluate(`await app.vault.create(${JSON.stringify(pfad)}, ${JSON.stringify(text)}); return true;`);
  await warte(cdp, `app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(${JSON.stringify(pfad)}))?.frontmatter?.kategorie`, `Cache für ${pfad}`);
}

async function seedeRegeln(cdp: Cdp, root: string): Promise<void> {
  const p = regelPfade(root);
  await entferneRegelProben(cdp, root);
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 800)); return true;`);
  await legeAn(cdp, p.a, regelText("gsmokealpha", 910));
  await legeAn(cdp, p.b, regelText("gsmokebeta", 920, { aliases: ["gsmokedoppelt"] }));
  await legeAn(cdp, p.k, regelText("gsmokedoppelt", 930));
  await legeAn(cdp, p.alt, regelText("gsmokealt", 940, { deprecated: true }));
  await legeAn(cdp, p.halb, "---\nkategorie: categorizer-rule\npattern: gsmokehalb\n---\nunvollständig\n");
  await legeAn(cdp, p.fremd, "---\nkategorie: notiz\ndeprecated: true\n---\nfremd\n");
  await oeffneRegeln(cdp);
  await warte(cdp, zeile("gsmokealpha"), "Zeile gsmokealpha");
}

/** Alle Regel-Notizen samt Archiv und der fremden Notiz, Pfad und Inhalt. */
async function regelStand(cdp: Cdp, root: string): Promise<string> {
  const p = regelPfade(root);
  const dateien = [...(await listeDateien(cdp, p.ordner)), ...(await listeDateien(cdp, p.archiv)), p.fremd];
  const teile: string[] = [];
  for (const f of dateien) teile.push(`${f}\n${(await readNote(cdp, f)) ?? "(fehlt)"}`);
  return teile.join("\n=====\n");
}

/**
 * Regel-Notizen und eine fremde Notiz verweisen mit vollem Pfad auf `ziel`, und Obsidian zieht Verweise ohne Rückfrage nach: beim Verschieben ins Archiv
 * ändert es dann Notizen mitten im Lauf. Mit obsidian-kit 0.128.0 brach das Zurückholen hier mit „changed after the restore plan was made“ ab,
 * während alle Punkte ohne Verweise grün blieben. Ausschlaggebend ist `partner`: eine zweite Datei, die der Lauf selbst sichert und zurückholt und die auf die
 * bewegte verweist (beim Zusammenführen das Ziel, beim Archivieren eine zweite veraltete Regel, gegenseitig). Gibt die Funktion zurück, die Obsidians
 * Einstellungen wiederherstellt.
 */
async function verlinke(cdp: Cdp, root: string, ziel: string, partner: string, gegenseitig: boolean): Promise<() => Promise<unknown>> {
  const p = regelPfade(root);
  const vorher = await cdp.evaluate<unknown[]>(`return [app.vault.getConfig("alwaysUpdateLinks") ?? false, app.vault.getConfig("newLinkFormat") ?? "shortest"];`);
  await cdp.evaluate(`app.vault.setConfig("alwaysUpdateLinks", true); app.vault.setConfig("newLinkFormat", "absolute"); return true;`);
  const paare: [string, string][] = [[ziel, ziel], [p.k, ziel], [p.fremd, ziel], [partner, ziel], ...(gegenseitig ? [[ziel, partner] as [string, string]] : [])];
  for (const [von, nach] of paare) {
    await cdp.evaluate(`
      await app.vault.process(app.vault.getFileByPath(${JSON.stringify(von)}), (t) => t + ${JSON.stringify(`siehe [[${nach.replace(/\.md$/, "")}]]
`)});
      return true;
    `);
    await warte(cdp, `app.metadataCache.resolvedLinks[${JSON.stringify(von)}]?.[${JSON.stringify(nach)}]`, `Verweis ${von} → ${nach}`);
  }
  return () => cdp.evaluate(`app.vault.setConfig("alwaysUpdateLinks", ${JSON.stringify(vorher[0])}); app.vault.setConfig("newLinkFormat", ${JSON.stringify(vorher[1])}); return true;`);
}

async function pruefeVerlinkt(cdp: Cdp, root: string, art: "merge" | "archive", name: (typeof PUNKTE)[number]): Promise<void> {
  const p = regelPfade(root);
  await seedeRegeln(cdp, root);
  const ziel = art === "merge" ? p.a : p.alt;
  const partner = art === "merge" ? p.b : `${p.ordner}/gsmoke-alt2.md`;
  if (art === "archive") await legeAn(cdp, partner, regelText("gsmokealtzwei", 941, { deprecated: true }));
  const zuruecksetzen = await verlinke(cdp, root, ziel, partner, art === "archive");
  try {
    await cdp.evaluate(`app.plugins.plugins["${PLUGIN_ID}"].pluginData.mergeSourceMode = "archive"; return true;`);
    await oeffneRegeln(cdp);
    await warte(cdp, zeile("gsmokealpha"), "Zeile gsmokealpha");
    const vorher = await regelStand(cdp, root);
    let bestaetigt: boolean;
    if (art === "merge") {
      await cdp.evaluate(`(${zeile("gsmokealpha")}).querySelector('[aria-label="Merge into another rule"]').click(); return true;`);
      await warte(cdp, `document.querySelector(".modal-container select")`, "Zusammenführen-Dialog");
      await cdp.evaluate(`const s = document.querySelector(".modal-container select"); s.value = ${JSON.stringify(p.b)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true;`);
      await oben(cdp, "Merge…");
      bestaetigt = await oben(cdp, "Merge");
    } else {
      await cdp.evaluate(`[...document.querySelectorAll(".fl-rules-deprecated button")].find((b) => b.textContent.trim() === "Archive all").click(); return true;`);
      bestaetigt = await oben(cdp, "Archive all");
    }
    await cdp.evaluate(`await new Promise((r) => setTimeout(r, 3000)); return true;`);
    const nachgezogen = ((await readNote(cdp, p.k)) ?? "").includes("_Archive/");
    const geholt = await holeZurueck(cdp);
    await cdp.evaluate(`await new Promise((r) => setTimeout(r, 2000)); return true;`);
    const folgedialog = await cdp.evaluate<string>(`return document.querySelector(".modal-container")?.textContent?.slice(0, 160) ?? "";`);
    const zurueck = await regelStand(cdp, root);
    record(name, bestaetigt && nachgezogen && geholt && folgedialog === "" && zurueck === vorher,
      `Verweis ${nachgezogen ? "nachgezogen" : "NICHT nachgezogen"} · zurückgeholt ${zurueck === vorher ? "byte-gleich" : "ABWEICHEND"} · Folgedialog „${folgedialog}“`);
  } finally {
    await schliesseModale(cdp);
    await zuruecksetzen();
    await cdp.evaluate(`app.plugins.plugins["${PLUGIN_ID}"].pluginData.mergeSourceMode = "deprecate"; return true;`);
  }
}

async function pruefeTabRegeln(cdp: Cdp, root: string): Promise<void> {
  await seedeRegeln(cdp, root);
  const t = await cdp.evaluate<{ reihen: string[]; gruppe: string; desc: string; veraltet: string[]; konflikt: string; konfliktBreite: number; halb: string[] }>(`
    const body = document.querySelector(".fl-rules");
    const namen = (cls) => [...body.querySelectorAll(cls + " .setting-item:not(.setting-item-heading) .setting-item-name")].map((n) => n.textContent);
    return {
      reihen: [...body.children].map((c) => [...c.classList].find((x) => x.startsWith("fl-rules-") && x !== "fl-rules-section")).filter(Boolean),
      gruppe: [...body.querySelectorAll(".fl-rules-group .setting-item-heading")].map((n) => n.textContent.trim()).find((x) => x.startsWith(${JSON.stringify(SMOKE_KONTO)})) ?? "",
      desc: (${zeile("gsmokealpha")})?.querySelector(".setting-item-description")?.textContent ?? "",
      veraltet: namen(".fl-rules-deprecated"),
      konflikt: body.querySelector(".fl-rules-conflicts")?.textContent ?? "",
      // Sichtbar, nicht nur im DOM: die Knöpfe hatten das Muster auf Breite null gedrückt (Bildbefund 2026-12-05).
      konfliktBreite: Math.round(body.querySelector(".fl-rules-conflicts .setting-item:not(.setting-item-heading) .setting-item-name")?.getBoundingClientRect().width ?? 0),
      halb: namen(".fl-rules-incomplete"),
    };
  `);
  const soll = ["fl-rules-conflicts", "fl-rules-incomplete", "fl-rules-group"];
  const ok = soll.every((x, i) => t.reihen[i] === x) && t.gruppe === `${SMOKE_KONTO} (3)` && /0 matches in the journal · priority 910/.test(t.desc)
    && t.veraltet.includes("gsmoke-alt.md") && !t.veraltet.includes("gui-smoke-fremd.md") && t.konflikt.includes("gsmokedoppelt") && t.konfliktBreite > 100 && t.halb.includes("gsmoke-halb.md");
  record("Tab Regeln: Konflikte und unvollständige oben, Gruppen nach Konto mit Trefferzahl, veraltete getrennt", ok,
    `Abfolge ${t.reihen.slice(0, 3).join(", ")} · Gruppe „${t.gruppe}“ · Zeile „${t.desc}“ · veraltet ${t.veraltet.join(", ")} · unvollständig ${t.halb.join(", ")} · Konfliktmuster ${t.konfliktBreite} px breit`);
}

async function pruefeBearbeiten(cdp: Cdp, root: string): Promise<void> {
  const p = regelPfade(root);
  await seedeRegeln(cdp, root);
  const vorher = await regelStand(cdp, root);
  await cdp.evaluate(`(${zeile("gsmokealpha")}).querySelector('[aria-label="Edit rule"]').click(); return true;`);
  await warte(cdp, `document.querySelector(".modal-container input[list]")`, "Bearbeiten-Dialog");
  await cdp.evaluate(`
    const i = document.querySelector(".modal-container input[list]");
    i.value = ${JSON.stringify(`${SMOKE_KONTO}:Neu`)};
    i.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  `);
  const gespeichert = await oben(cdp, "Save changes");
  const abgebrochen = await oben(cdp, "Cancel");
  const nachAbbruch = await regelStand(cdp, root);
  await oben(cdp, "Save changes");
  await oben(cdp, "Save changes");
  await warte(cdp, `!document.querySelector(".modal-container")`, "Dialog zu");
  const text = (await readNote(cdp, p.a)) ?? "";
  const hinweis = await pollUntil<boolean>(cdp, `return document.querySelector(".fl-rebuild-hint button") ? true : null;`, 8000, 300);
  record("Regel bearbeiten: „Abbrechen“ schreibt nichts, Bestätigen ändert die Notiz und zeigt den Neuaufbau-Hinweis",
    gespeichert && abgebrochen && nachAbbruch === vorher && text.includes(`${SMOKE_KONTO}:Neu`) && /priority: 910/.test(text) && hinweis === true,
    `Abbruch: ${nachAbbruch === vorher ? "byte-gleich" : "GEÄNDERT"} · Konto ${text.includes(":Neu") ? "geändert" : "unverändert"} · Hinweis ${hinweis ? "da" : "fehlt"}`);
}

async function pruefeZusammenfuehren(cdp: Cdp, root: string, modus: "deprecate" | "delete" | "archive", name: (typeof PUNKTE)[number]): Promise<void> {
  const p = regelPfade(root);
  await seedeRegeln(cdp, root);
  await cdp.evaluate(`app.plugins.plugins["${PLUGIN_ID}"].pluginData.mergeSourceMode = ${JSON.stringify(modus)}; return true;`);
  await oeffneRegeln(cdp);
  await warte(cdp, zeile("gsmokealpha"), "Zeile gsmokealpha");
  const vorher = await regelStand(cdp, root);
  const waehle = async (): Promise<void> => {
    await cdp.evaluate(`(${zeile("gsmokealpha")}).querySelector('[aria-label="Merge into another rule"]').click(); return true;`);
    await warte(cdp, `document.querySelector(".modal-container select")`, "Zusammenführen-Dialog");
    await cdp.evaluate(`
      const s = document.querySelector(".modal-container select");
      s.value = ${JSON.stringify(p.b)};
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    `);
  };
  await waehle();
  await oben(cdp, "Merge…");
  const abgebrochen = await oben(cdp, "Cancel");
  const nachAbbruch = await regelStand(cdp, root);
  await oben(cdp, "Merge…");
  const bestaetigt = await oben(cdp, "Merge");
  await warte(cdp, `!document.querySelector(".modal-container")`, "Dialog zu");
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 1500)); return true;`);
  const ziel = (await readNote(cdp, p.b)) ?? "";
  const quelle = await readNote(cdp, p.a);
  const archiv = await readNote(cdp, `${p.archiv}/gsmoke-a.md`);
  const stellung = modus === "delete" ? quelle === null && archiv === null
    : modus === "deprecate" ? /deprecated: true/.test(quelle ?? "") && archiv === null
    : quelle === null && /deprecated: true/.test(archiv ?? "");
  const geholt = await holeZurueck(cdp);
  const zurueck = await regelStand(cdp, root);
  record(name, abgebrochen && nachAbbruch === vorher && bestaetigt && /- gsmokealpha/.test(ziel) && stellung && geholt && zurueck === vorher,
    `Abbruch ${nachAbbruch === vorher ? "byte-gleich" : "GEÄNDERT"} · Alias ${/- gsmokealpha/.test(ziel) ? "im Ziel" : "fehlt"} · Stellung ${stellung ? "erfüllt" : "NICHT erfüllt"} · zurückgeholt ${zurueck === vorher ? "byte-gleich" : "ABWEICHEND"}`);
  await cdp.evaluate(`app.plugins.plugins["${PLUGIN_ID}"].pluginData.mergeSourceMode = "deprecate"; return true;`);
}

async function pruefeUmbenennen(cdp: Cdp, root: string): Promise<void> {
  const p = regelPfade(root);
  await seedeRegeln(cdp, root);
  const vorher = await regelStand(cdp, root);
  await cdp.evaluate(`[...document.querySelectorAll(".fl-view-header button")].find((b) => b.textContent.trim() === "Rename account…" && b.offsetParent).click(); return true;`);
  await warte(cdp, `document.querySelector(".modal-container select")`, "Umbenennen-Dialog");
  await cdp.evaluate(`
    const s = document.querySelector(".modal-container select");
    s.value = ${JSON.stringify(SMOKE_KONTO)};
    s.dispatchEvent(new Event("change", { bubbles: true }));
    const i = document.querySelector(".modal-container input[list]");
    i.value = ${JSON.stringify(`${SMOKE_KONTO}:Um`)};
    i.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  `);
  const vorschauText = await cdp.evaluate<string>(`return ${oberstes}.querySelector(".fl-surface").textContent;`);
  await oben(cdp, "Rename…");
  const abgebrochen = await oben(cdp, "Cancel");
  const nachAbbruch = await regelStand(cdp, root);
  await oben(cdp, "Rename…");
  const bestaetigt = await oben(cdp, "Rename");
  await warte(cdp, `!document.querySelector(".modal-container")`, "Dialog zu");
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 1500)); return true;`);
  let umbenannt = 0;
  for (const f of [p.a, p.b, p.k, p.alt]) if (((await readNote(cdp, f)) ?? "").includes(`ledger_account: ${SMOKE_KONTO}:Um`)) umbenannt++;
  const geholt = await holeZurueck(cdp);
  const zurueck = await regelStand(cdp, root);
  record("Konto umbenennen: „Abbrechen“ schreibt nichts, Bestätigen ändert alle Regeln des Kontos",
    abgebrochen && nachAbbruch === vorher && bestaetigt && umbenannt === 4 && geholt && zurueck === vorher,
    `Vorschau „${vorschauText}“ · Abbruch ${nachAbbruch === vorher ? "byte-gleich" : "GEÄNDERT"} · ${umbenannt}/4 umbenannt · zurückgeholt ${zurueck === vorher ? "byte-gleich" : "ABWEICHEND"}`);
}

async function pruefeVeraltete(cdp: Cdp, root: string, art: "Delete all" | "Archive all", name: (typeof PUNKTE)[number]): Promise<void> {
  const p = regelPfade(root);
  await seedeRegeln(cdp, root);
  const vorher = await regelStand(cdp, root);
  const druecke = async (): Promise<void> => {
    await cdp.evaluate(`[...document.querySelectorAll(".fl-rules-deprecated button")].find((b) => b.textContent.trim() === ${JSON.stringify(art)}).click(); return true;`);
  };
  await druecke();
  const abgebrochen = await oben(cdp, "Cancel");
  const nachAbbruch = await regelStand(cdp, root);
  await druecke();
  const bestaetigt = await oben(cdp, art);
  await cdp.evaluate(`await new Promise((r) => setTimeout(r, 1500)); return true;`);
  const alt = await readNote(cdp, p.alt);
  const archiv = await readNote(cdp, `${p.archiv}/gsmoke-alt.md`);
  const fremd = await readNote(cdp, p.fremd);
  const wirkung = alt === null && (art === "Delete all" ? archiv === null : archiv !== null);
  const geholt = await holeZurueck(cdp);
  const zurueck = await regelStand(cdp, root);
  record(name, abgebrochen && nachAbbruch === vorher && bestaetigt && wirkung && fremd !== null && geholt && zurueck === vorher,
    `Abbruch ${nachAbbruch === vorher ? "byte-gleich" : "GEÄNDERT"} · veraltete Regel ${wirkung ? "wie erwartet" : "NICHT wie erwartet"} · fremde Notiz ${fremd === null ? "WEG" : "da"} · zurückgeholt ${zurueck === vorher ? "byte-gleich" : "ABWEICHEND"}`);
}

// Gesucht wird im Element des offenen Tabs, nicht im Dokument des Fensters: das gilt, wo immer Obsidian die Einstellungen zeichnet.
const tabEl = `(app.setting.activeTab?.containerEl.ownerDocument)`;
// Seit der Kit-Übersicht liegt die Gruppe auf der Unterseite „Categorizer rules“.
const einstellung = (name: string): string => `[...(${tabEl}?.querySelectorAll(".setting-item") ?? [])].find((z) => z.querySelector(".setting-item-name")?.textContent === ${JSON.stringify(name)})`;

async function oeffneEinstellungen(cdp: Cdp): Promise<void> {
  await schliesseModale(cdp);
  await clearNotices(cdp);
  await cdp.evaluate(`app.setting.open(); app.setting.openTabById("${PLUGIN_ID}"); await new Promise((r) => setTimeout(r, 1200)); return true;`);
  await cdp.evaluate(`[...(app.setting.activeTab?.containerEl.querySelectorAll(".setting-item") ?? [])].find((z) => z.querySelector(".setting-item-name")?.textContent === "Categorizer rules")?.click(); await new Promise((r) => setTimeout(r, 1000)); return true;`);
  if (!(await pollUntil<boolean>(cdp, `return (${einstellung("When merging rules")}) ? true : null;`, 15_000, 300))) {
    const lage = await cdp.evaluate<string>(`
      const el = ${tabEl};
      return JSON.stringify({ tab: app.setting.activeTab?.id ?? null,  namen: [...(el?.querySelectorAll(".setting-item-name") ?? [])].map((n) => n.textContent).slice(0, 40), text: (el?.body?.textContent ?? "").slice(0, 200) });
    `);
    await schliesseEinstellungen(cdp);
    throw new Vorbedingung(`Nicht erreicht: Einstellung „When merging rules“ — ${lage}`);
  }
  await cdp.evaluate(`(${einstellung("When merging rules")}).scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 400)); return true;`);
}

async function pruefeEinstellungsgruppe(cdp: Cdp): Promise<void> {
  const gespeichert = (): Promise<{ modus?: string; ordner?: string }> => cdp.evaluate(`
    const d = JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/${PLUGIN_ID}/data.json"));
    return { modus: d.mergeSourceMode, ordner: d.ruleArchiveFolder };
  `);
  await oeffneEinstellungen(cdp);
  const stellungen = await cdp.evaluate<string[]>(`return [...(${einstellung("When merging rules")}).querySelector("select").options].map((o) => o.value);`);
  const gelesen: string[] = [];
  for (const modus of ["delete", "archive", "deprecate"]) {
    await cdp.evaluate(`
      const s = (${einstellung("When merging rules")}).querySelector("select");
      s.value = ${JSON.stringify(modus)};
      s.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 1000));
      return true;
    `);
    gelesen.push((await gespeichert()).modus ?? "(fehlt)");
  }
  // Obsidian zeichnet das Ordner-Feld als Auswahlknopf (Combobox), nicht als Textfeld: gewählt wird aus den vorhandenen Ordnern,
  // geleert über den Knopf daneben. Die Unterseite wird neu geöffnet, weil das Umschalten oben sie neu zeichnen kann.
  await cdp.evaluate(`if (!app.vault.getAbstractFileByPath("gsmoke-archiv")) await app.vault.createFolder("gsmoke-archiv"); return true;`);
  await oeffneEinstellungen(cdp);
  const zeileOrdner = `(${einstellung("Rule archive folder")})`;
  await warte(cdp, `${zeileOrdner}?.querySelector(".combobox-button")`, "Auswahlknopf Archivordner");
  await cdp.evaluate(`${zeileOrdner}.querySelector(".combobox-button").click(); await new Promise((r) => setTimeout(r, 800)); return true;`);
  const eintrag = `[...${tabEl}.querySelectorAll(".suggestion-item")].find((e) => e.textContent.trim() === "gsmoke-archiv")`;
  if (!(await pollUntil<boolean>(cdp, `return (${eintrag}) ? true : null;`, 10_000, 300))) {
    const html = await cdp.evaluate<string>(`return [...${tabEl}.body.children].slice(-3).map((e) => e.outerHTML.slice(0, 500)).join(" || ");`);
    throw new Vorbedingung(`Nicht erreicht: Eintrag gsmoke-archiv in der Ordnerauswahl — ${html}`);
  }
  await cdp.evaluate(`(${eintrag}).click(); await new Promise((r) => setTimeout(r, 1200)); return true;`);
  const gesetzt = (await gespeichert()).ordner ?? "(fehlt)";
  await cdp.evaluate(`${zeileOrdner}.querySelector(".combobox-clear-button").click(); await new Promise((r) => setTimeout(r, 1200)); return true;`);
  const geleert = (await gespeichert()).ordner ?? "(fehlt)";
  await cdp.evaluate(`const o = app.vault.getAbstractFileByPath("gsmoke-archiv"); if (o) await app.vault.delete(o, true); return true;`);
  await schliesseEinstellungen(cdp);
  record(EINSTELLUNGEN_PUNKT, stellungen.join() === "deprecate,delete,archive" && gelesen.join() === "delete,archive,deprecate" && gesetzt === "gsmoke-archiv" && geleert === "",
    `Stellungen ${stellungen.join(", ")} · data.json nacheinander ${gelesen.join(", ")} · Archivordner „${gesetzt}“, geleert „${geleert}“`);
}

async function pruefeOhneAscii(cdp: Cdp, root: string): Promise<void> {
  const ordner = regelPfade(root).ordner;
  const vorher = await listeDateien(cdp, ordner);
  await schliesseModale(cdp);
  await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(TBC_COMMAND_ID)}); return true;`);
  const knopf = `[...document.querySelectorAll("table button")].find((b) => /^Classify$/.test(b.textContent.trim()))`;
  await warte(cdp, knopf, "„Classify“-Knopf im TBC-Tab");
  if (!(await clickReal(cdp, knopf))) throw new Vorbedingung("Klick auf „Classify“ erreichte den Knopf nicht");
  await warte(cdp, `document.querySelector(".modal-container input[list]")`, "Regel-Dialog");
  await cdp.evaluate(`
    const muster = document.querySelector(".modal-container input");
    muster.value = "€€";
    muster.dispatchEvent(new Event("input", { bubbles: true }));
    const konto = document.querySelector(".modal-container input[list]");
    konto.value = ${JSON.stringify(SMOKE_KONTO)};
    konto.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  `);
  await clearNotices(cdp);
  const gespeichert = await oben(cdp, "Save rule");
  await warte(cdp, `!document.querySelector(".modal-container")`, "Dialog zu");
  const neu = (await listeDateien(cdp, ordner)).filter((f) => !vorher.includes(f));
  await oeffneRegeln(cdp);
  const geholt = await holeZurueck(cdp);
  const danach = await listeDateien(cdp, ordner);
  record(OHNE_ASCII_PUNKT, gespeichert && neu.join() === `${ordner}/regel.md` && geholt && danach.join("|") === vorher.join("|"),
    `neu ${neu.join(", ") || "nichts"} · zurückgeholt ${geholt ? "bestätigt" : "ohne Rückfrage"} · Ordner ${danach.join("|") === vorher.join("|") ? "wie vorher" : "ABWEICHEND"}`);
}

/** Bilder des Tabs, des Zusammenführen-Dialogs und der Einstellungsgruppe, hell und dunkel. */
async function nimmBilder(cdp: Cdp, root: string, ziel: string, geraet: string, port: number, vault: string): Promise<void> {
  await seedeRegeln(cdp, root);
  await cdp.evaluate(`app.plugins.plugins["${PLUGIN_ID}"].pluginData.rulesChangedAt = new Date().toISOString(); return true;`);
  for (const [thema, kurz] of [["moonstone", "hell"], ["obsidian", "dunkel"]] as const) {
    await cdp.evaluate(`app.changeTheme(${JSON.stringify(thema)}); await new Promise((r) => setTimeout(r, 800)); return true;`);
    await oeffneRegeln(cdp);
    await warte(cdp, zeile("gsmokealpha"), "Zeile gsmokealpha");
    await cdp.evaluate(`(${zeile("gsmokealpha")}).closest(".fl-rules-group").scrollIntoView({ block: "center" }); document.querySelector(".fl-rules").scrollTop = 0; await new Promise((r) => setTimeout(r, 500)); return true;`);
    writeFileSync(join(ziel, `regeln-${geraet}-${kurz}.png`), await capture(cdp));
    await cdp.evaluate(`(${zeile("gsmokealpha")}).querySelector('[aria-label="Merge into another rule"]').click(); await new Promise((r) => setTimeout(r, 800)); return true;`);
    writeFileSync(join(ziel, `zusammenfuehren-${geraet}-${kurz}.png`), await capture(cdp));
    await oeffneEinstellungen(cdp);
    // Am Desktop zeichnet Obsidian die Einstellungen in ein eigenes Fenster, am Telefon (emuliert) in das Hauptfenster.
    const fenster = await attachTo("settings", port, vault).catch(() => null);
    writeFileSync(join(ziel, `einstellungen-${geraet}-${kurz}.png`), await capture(fenster ?? cdp));
    console.log(`  Bild einstellungen-${geraet}-${kurz}: ${fenster ? "Einstellungsfenster" : "Hauptfenster"}`);
    fenster?.close();
    await schliesseEinstellungen(cdp);
  }
  await cdp.evaluate(`app.changeTheme("moonstone"); return true;`);
  await entferneRegelProben(cdp, root);
}

/** Jede Buchung des Journals als „Tag | Konto Betrag | …“, ohne Kommentare; die Liste ist sortiert, Doppelte bleiben sichtbar. */
function buchungen(journal: string): string[] {
  const aus: string[] = [];
  let tag: string | null = null;
  let posten: string[] = [];
  const schliesse = (): void => {
    if (tag !== null) aus.push(`${tag} | ${posten.sort().join(" | ")}`);
    tag = null;
    posten = [];
  };
  for (const zeile of journal.split("\n")) {
    const kopf = /^(\d{4}-\d{2}-\d{2})/.exec(zeile);
    if (kopf) { schliesse(); tag = kopf[1] ?? ""; continue; }
    if (!/^\s+\S/.test(zeile)) { schliesse(); continue; }
    if (tag !== null && !/^\s*;/.test(zeile)) posten.push(zeile.replace(/\s*;.*$/, "").trim().replace(/\s+/g, " "));
  }
  schliesse();
  return aus.sort();
}

/** Erfundene Nummern des Fixtures, je Konto in einer anderen Schreibweise in `konten.yaml` und in der CSV. */
const SCHREIBWEISEN = [
  { csv: "ME00000001", plain: "GB00ACME00000001", yaml: "GB00 ACME 0000 0001", datei: "GB00ACME00000001" },
  { csv: "ME00000002", plain: "GB00ACME00000002", yaml: "GB00ACME00000002", datei: "GB00 ACME 0000 0002" },
  { csv: "ME00000003", plain: "GB00ACME00000003", yaml: "GB00 ACME00000003", datei: "GB00ACME 0000 0003" },
] as const;

async function pruefeSchreibweisen(cdp: Cdp, root: string): Promise<void> {
  await ladePluginNeu(cdp);
  await runImport(cdp);
  const vorher = buchungen((await readNote(cdp, `${root}/Ledger/journal.ledger`)) ?? "");
  const yaml = `${root}/${KONTEN_NAME}`;
  const originale = await cdp.evaluate<Record<string, string>>(`
    const a = app.vault.adapter;
    const aus = {};
    const csvs = app.vault.getFiles().map((f) => f.path).filter((p) => p.startsWith(${JSON.stringify(`${root}/`)}) && /ME0000000[123].*\.csv$/i.test(p) && !p.includes("/.fl-"));
    for (const p of [${JSON.stringify(yaml)}, ...csvs]) {
      let s = "";
      for (const b of new Uint8Array(await a.readBinary(p))) s += String.fromCharCode(b);
      aus[p] = s;
    }
    return aus;
  `);
  const schreibe = async (inhalte: Record<string, string>): Promise<void> => {
    await cdp.evaluate(`
      for (const [p, s] of Object.entries(${JSON.stringify(inhalte)})) await app.vault.adapter.writeBinary(p, Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer);
      return true;
    `);
  };
  let nachher: string[] = [];
  let meldung = "";
  let ersetzt = 0;
  try {
    const neu: Record<string, string> = {};
    for (const [pfad, text] of Object.entries(originale)) {
      let t = text;
      for (const k of SCHREIBWEISEN) {
        const ziel = pfad === yaml ? k.yaml : pfad.includes(k.csv) ? k.datei : null;
        if (ziel === null || ziel === k.plain) continue;
        ersetzt += t.split(k.plain).length - 1;
        t = t.split(k.plain).join(ziel);
      }
      neu[pfad] = t;
    }
    await schreibe(neu);
    await ladePluginNeu(cdp);
    meldung = await runImport(cdp);
    nachher = buchungen((await readNote(cdp, `${root}/Ledger/journal.ledger`)) ?? "");
  } finally {
    await schreibe(originale);
    await ladePluginNeu(cdp);
    await runImport(cdp);
  }
  const konten = ["Assets:Bank:Everyday Checking", "Assets:Bank:Household Pool", "Liabilities:Credit Card:Everyday Visa"];
  const je = (liste: string[]): string => konten.map((k) => `${k.split(":").pop()}=${liste.filter((b) => b.includes(k)).length}`).join(", ");
  const fehlt = vorher.filter((b) => !nachher.includes(b));
  const fremd = nachher.filter((b) => !vorher.includes(b));
  const alleBelegt = konten.every((k) => vorher.some((b) => b.includes(k)));
  record(
    SCHREIBWEISEN_PUNKT,
    ersetzt > 3 && Object.keys(originale).length === 4 && alleBelegt && !/fehlgeschlagen|failed/i.test(meldung) && vorher.length === nachher.length && JSON.stringify(vorher) === JSON.stringify(nachher),
    `${ersetzt} Nummern umgeschrieben in ${Object.keys(originale).length} Dateien; Buchungen ${vorher.length} → ${nachher.length}; je Konto vorher ${je(vorher)}, nachher ${je(nachher)}; fehlen ${fehlt.length}, neu ${fremd.length}${fremd[0] !== undefined ? ` (z. B. ${fremd[0].slice(0, 110)})` : ""}; Meldung „${meldung.slice(0, 90)}“`,
  );
}

/** Misst bei 260 px Breite, ob ein Betrag über den rechten Rand der Ansicht ragt. */
async function pruefeSchmal(cdp: Cdp): Promise<void> {
  const teile: string[] = [];
  let gut = true;
  for (const befehl of ["open-finance-dashboard", "open-saldo-overview"]) {
    const r = await cdp.evaluate<{ breite: number; betraege: number; aussen: string[]; rahmen: { x: number; y: number; width: number; height: number } }>(`
      app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:`)} + ${JSON.stringify(befehl)});
      await new Promise((ok) => setTimeout(ok, 1500));
      const leaf = app.workspace.getLeavesOfType("finance-hub")[0];
      await app.workspace.revealLeaf(leaf);
      const el = leaf.view.containerEl;
      const alt = el.style.width;
      el.style.width = "260px";
      for (const n of document.querySelectorAll(".notice")) n.remove();
      await new Promise((ok) => setTimeout(ok, 500));
      const inhalt = el.querySelector(".view-content") ?? el;
      const rand = inhalt.getBoundingClientRect().right;
      const istBetrag = (e) => { const t = e.textContent.trim(); return t.length < 24 && /€\\s?[-−+]?\\d|\\d\\s?(€|EUR)/.test(t); };
      const zahlen = [...inhalt.querySelectorAll("*")].filter((e) => istBetrag(e) && ![...e.children].some(istBetrag) && e.getClientRects().length > 0);
      const aussen = zahlen.filter((e) => e.getBoundingClientRect().right > rand + 1).map((e) => e.textContent.trim() + " +" + Math.round(e.getBoundingClientRect().right - rand) + "px");
      window.__schmalAlt = alt;
      const k = el.getBoundingClientRect();
      return { breite: Math.round(el.getBoundingClientRect().width), betraege: zahlen.length, aussen, rahmen: { x: k.x, y: k.y, width: Math.min(k.width + 120, window.innerWidth - k.x), height: k.height } };
    `);
    const ziel = process.env["SCHMAL_BILDER"];
    if (ziel) writeFileSync(join(ziel, `schmal-${befehl}.png`), await capture(cdp, r.rahmen));
    await cdp.evaluate(`app.workspace.getLeavesOfType("finance-hub")[0].view.containerEl.style.width = window.__schmalAlt; delete window.__schmalAlt; return true;`);
    if (r.breite > 270 || r.betraege === 0 || r.aussen.length > 0) gut = false;
    teile.push(`${befehl} (${r.breite} px): ${r.betraege} Beträge, außerhalb ${r.aussen.length}${r.aussen.length > 0 ? ` (${r.aussen.slice(0, 3).join("; ")})` : ""}`);
  }
  record(SCHMAL_PUNKT, gut, teile.join(" · "));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.has("setup")) {
    const vaultDir = stagingVaultDir(args.value("vault") ?? REPO_NAME);
    console.log(`Staging-Vault: ${vaultDir}`);
    for (const zeile of buildVault({
      repoRoot: cwd(),
      vaultDir,
      fixtureDir: join(cwd(), "docs/images/fixture"),
      generator: "make-ledger.mjs",
      pluginId: PLUGIN_ID,
    })) {
      console.log(`  ${zeile}`);
    }
    console.log("\nWeiter laut Kopfkommentar: Zweitinstanz mit eigenem Profil und Port starten, Lock nehmen, dann ohne --setup laufen.");
    return;
  }

  const portText = args.value("port");
  if (portText === undefined) {
    throw new Error("--port <n> fehlt. Es gibt keinen Standardport: 9222 gehört der regulären Instanz (Kopfkommentar: Zweitinstanz).");
  }
  const port = Number(portText);
  const vault = args.value("vault") ?? REPO_NAME;
  const keepBackup = args.has("keep-backup");

  console.log(`GUI-Smoke finance-ledger — Obsidian auf Port ${port}, Vault ${vault}\n`);
  const erste = await attachTo("workspace", port, vault);
  if (!erste) {
    throw new Error(`Kein Obsidian-Fenster mit dem Vault "${vault}" auf Port ${port}. Kopfkommentar: Zweitinstanz starten (nach --setup).`);
  }
  // Veränderlich: nach der Mobil-Emulation (lädt neu) tritt eine frische Verbindung an diese Stelle.
  let cdp: Cdp = erste;
  let rettung: string | null = null;
  let root = "";
  // Außerhalb des `try`, damit das `finally` die Spur auch nach einem Abbruch entfernt.
  let markierteNotiz: string | null = null;
  let markierungVorher: string | null = null;

  // Alles, was der Lauf an der Konto-Notiz und an konten.yaml ändert, geht als EIN Schritt beim Abbruch-Modul der
  // Brücke wieder zurück (`beimAbbruch`, angemeldet vor der ersten Mutation). Ctrl-C/SIGTERM: das Modul sperrt den
  // Hauptzweig, fährt den Schritt, druckt die Bilanz, Exit 130 — der frühere lokale Handler lief neben dem `finally`
  // her. Die Rettungskopie wird bewusst NICHT gelöscht: ein abgebrochener Lauf ist kein bestätigt grüner, und die
  // Kopie ist genau für den unklaren Fall da. Idempotent (das Zurückschreiben und das Umbenennen prüfen vorher).
  const zustandZurueck = async (): Promise<void> => {
    if (markierteNotiz !== null && markierungVorher !== null) {
      await cdp.evaluate(`
        const file = app.vault.getAbstractFileByPath(${JSON.stringify(markierteNotiz)});
        if (file) await app.vault.modify(file, ${JSON.stringify(markierungVorher)});
        return true;
      `);
    }
    if (root) await stelleKontenWiederHer(cdp, root);
    if (rettung) console.log(`\nRettungskopie steht (Abbruch, nicht gelöscht): ${rettung}`);
  };
  const zustand = beimAbbruch(zustandZurueck, "Konto-Notiz und konten.yaml zurücksetzen");

  try {
    await cdp.mitschnitt((zeile: string) => console.log(`    [renderer] ${zeile}`));
    await requireVisible(cdp);

    // Vertrauensdialog, Restricted Mode und Plugin laden — in dieser Reihenfolge, aus der Brücke.
    const vor = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });

    // Herkunft des Builds: der Lauf misst den gebauten Repo-Stand, nicht den Store-Build im Vault (CORE-TEST-08 a).
    const ort = await cdp.evaluate<{ basePath: string; configDir: string }>(
      `return { basePath: app.vault.adapter.basePath, configDir: app.vault.configDir };`,
    );
    requireEigenerBuild(join(ort.basePath, ort.configDir, "plugins", PLUGIN_ID, "main.js"), join(cwd(), "main.js"));

    console.log("── Fundament");
    const aktiv = await cdp.evaluate<boolean>(
      `return !!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];`,
    );
    record("Plugin ist geladen", aktiv, aktiv ? vor.hinweis : `nicht in app.plugins — ${vor.hinweis}`);
    if (!aktiv) throw new Error("Ohne geladenes Plugin misst der Rest nichts.");

    const befehl = await cdp.evaluate<boolean>(
      `return !!app.commands.commands[${JSON.stringify(COMMAND_ID)}];`,
    );
    record("Befehl ist registriert", befehl, COMMAND_ID);

    root = await financeRoot(cdp);
    const vaultBase = await cdp.evaluate<string>(`return app.vault.adapter.basePath;`);
    console.log(`    Finanzordner: ${root}`);
    for (const zeile of await raeumeAuf(cdp, root)) console.log(`    Aufgeräumt: ${zeile}`);

    // Namensschema: `Konto 01 – …` im deutschen Arbeits-Vault, `Account 01 – …` im
    // getrackten Fixture unter docs/images/fixture (dort englisch, weil die README-Bilder
    // englisch sein müssen).
    const kontenOrdner = `${root}/10-Konten`;
    const kontoPfade = await cdp.evaluate<string[]>(`
      return app.vault.getMarkdownFiles()
        .map((f) => f.path)
        .filter((p) => p.startsWith(${JSON.stringify(kontenOrdner + "/")}) && /(Konto|Account) \\d/.test(p))
        .sort();
    `);
    record(
      "Konto-Notizen gefunden",
      kontoPfade.length > 0,
      `${kontoPfade.length} unter ${kontenOrdner}`,
    );
    if (kontoPfade.length === 0) throw new Error("Ohne Konto-Notizen ist die Grenze nicht prüfbar.");

    // Die Spur ist ein fester Text (SPUR) — ein Rest aus einem per SIGINT/SIGTERM
    // abgebrochenen früheren Lauf ist daran erkennbar, BEVOR dieser Lauf selbst eine Spur
    // setzt. Ohne diesen Punkt vergleicht "Prüf-Spur im eigenen Abschnitt gesetzt" gleiches
    // mit gleichem (die Spur war schon vorher drin) und bleibt still grün, egal was das
    // Plugin tut — genau der Fehler, den die Spur laut Kommentar oben verhindern soll.
    const spurRest = await cdp.evaluate<string[]>(`
      const gesucht = ${JSON.stringify(SPUR)};
      const treffer = [];
      for (const p of ${JSON.stringify(kontoPfade)}) {
        const f = app.vault.getAbstractFileByPath(p);
        if (f && (await app.vault.read(f)).includes(gesucht)) treffer.push(p);
      }
      return treffer;
    `);
    record(
      "Keine liegen gebliebene Pruef-Spur aus einem abgebrochenen frueheren Lauf",
      spurRest.length === 0,
      spurRest.length === 0
        ? "kein Rest in den Konto-Notizen"
        : `Spur in ${spurRest.length} Notiz(en) gefunden und entfernt: ${spurRest.join(", ")} — vermutlich Ctrl-C/Crash im vorigen Lauf vor dessen Aufräumen; dieser Lauf fährt normal weiter`,
    );
    if (spurRest.length > 0) {
      await cdp.evaluate(`
        const gesucht = ${JSON.stringify(SPUR)};
        for (const p of ${JSON.stringify(spurRest)}) {
          const f = app.vault.getAbstractFileByPath(p);
          if (f) {
            const text = await app.vault.read(f);
            await app.vault.modify(f, text.split(gesucht + "\\n").join("").split(gesucht).join(""));
          }
        }
        return true;
      `);
    }

    rettung = backup(vaultBase, root);
    console.log(`    Rettungskopie: ${rettung}`);
    console.log("");

    console.log("── Vorher-Aufnahme");
    const vorher = new Map<string, NoteSnapshot>();
    for (const pfad of kontoPfade) {
      const snap = await snapshot(cdp, pfad);
      if (snap) vorher.set(pfad, snap);
    }
    record("Vorzustand aufgenommen", vorher.size === kontoPfade.length, `${vorher.size} Notizen`);

    // Der Punkt „eigener Abschnitt überlebt" braucht einen Gegenstand. Alle Notizen trugen den
    // unveränderten Vorgabetext — ein Prüfpunkt, der Gleiches mit Gleichem vergleicht, ist auch
    // bei totaler Regeneration grün. Die Gegenprobe vom 2026-08-17 hat genau das gezeigt: 15/20
    // rot, dieser Punkt fälschlich grün. Deshalb schreibt der Treiber hier selbst eine Spur
    // hinein — und nimmt sie im `finally` wieder heraus.
    markierteNotiz = kontoPfade[0] ?? null;
    if (markierteNotiz !== null) {
      markierungVorher = (await readNote(cdp, markierteNotiz)) ?? null;
      if (markierungVorher !== null) {
        const markiert = markierungVorher.replace(
          "## 📌 Notizen",
          `## 📌 Notizen\n\n${SPUR}`,
        );
        await cdp.evaluate(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(markierteNotiz)});
          await app.vault.modify(file, ${JSON.stringify(markiert)});
          return true;
        `);
        const drin = markiert.includes(SPUR);
        record(
          "Prüf-Spur im eigenen Abschnitt gesetzt",
          drin,
          drin ? markierteNotiz.split("/").pop() ?? "" : "kein „📌 Notizen“ gefunden",
        );
        // Der Vorher-Schnappschuss muss die Spur kennen, sonst meldet der Vergleich
        // gleich die eigene Änderung als Verlust.
        const neu = await snapshot(cdp, markierteNotiz);
        if (neu) vorher.set(markierteNotiz, neu);
      } else {
        unmeasured("Prüf-Spur im eigenen Abschnitt gesetzt", `Notiz ${markierteNotiz} ließ sich nicht lesen`);
      }
    }
    const mitUserSection = [...vorher.values()].filter((s) => s.userSection !== null).length;
    const mitKomma = [...vorher.values()].filter((s) => s.anfangssaldo?.includes(",")).length;
    console.log(`    davon mit Marker-Block: ${mitUserSection}, mit Komma-Anfangssaldo: ${mitKomma}`);
    console.log("");

    console.log("── Import");
    const meldung = await runImport(cdp);
    console.log(`    Meldung: ${meldung.slice(0, 200)}`);
    const fehler = /fehlgeschlagen|failed/i.test(meldung);
    record("Import lief ohne Fehlermeldung", !fehler, fehler ? meldung.slice(0, 120) : "");

    const buchungen = /(\d+)\s+Buchungen|(\d+)\s+transactions/i.exec(meldung);
    const anzahl = Number(buchungen?.[1] ?? buchungen?.[2] ?? 0);
    record("Meldung nennt eine Buchungszahl", anzahl > 0, `${anzahl} Buchungen`);

    const notizMeldung = /(\d+)\s+Konto-\/Vertrags-Notiz|(\d+)\s+account\/contract note/i.exec(meldung);
    const notizen = Number(notizMeldung?.[1] ?? notizMeldung?.[2] ?? 0);
    record(
      "Meldung nennt nachgezogene Notizen",
      notizen > 0,
      notizen > 0 ? `${notizen} Notizen` : "keine Notizen-Zeile in der Meldung",
    );
    console.log("");

    console.log("── Die Grenze: was der Importer NICHT anfassen darf");
    const nachher = new Map<string, NoteSnapshot>();
    for (const pfad of kontoPfade) {
      const snap = await snapshot(cdp, pfad);
      if (snap) nachher.set(pfad, snap);
    }

    /** Abweichungen eines Feldes, lesbar benannt.
     *
     *  `String(obj)` ergibt bei den fremden Feldern `[object Object]` — die Gegenprobe
     *  meldete damit „Abweichung, aber welche?" und war als Diagnose wertlos. Objekte
     *  werden deshalb auf die tatsächlich verlorenen Schlüssel heruntergebrochen. */
    const zeige = (wert: unknown): string =>
      wert !== null && typeof wert === "object"
        ? Object.keys(wert as Record<string, unknown>).join(",") || "(leer)"
        : String(wert);

    const abw = <K extends keyof NoteSnapshot>(feld: K): string[] =>
      [...vorher.entries()]
        .filter(([p, v]) => JSON.stringify(nachher.get(p)?.[feld]) !== JSON.stringify(v[feld]))
        .map(([p, v]) => {
          const name = p.split("/").pop();
          const vorWert = v[feld];
          const nachWert = nachher.get(p)?.[feld];
          if (vorWert !== null && typeof vorWert === "object") {
            const weg = Object.keys(vorWert as Record<string, unknown>).filter(
              (k) => !(k in ((nachWert ?? {}) as Record<string, unknown>)),
            );
            return `${name}: verloren [${weg.join(", ") || "—"}]`;
          }
          return `${name}: ${zeige(vorWert)} → ${zeige(nachWert)}`;
        });

    const anfangAbw = abw("anfangssaldo");
    record(
      "anfangssaldo_eur unverändert — samt Komma-Schreibweise",
      anfangAbw.length === 0 && mitKomma > 0,
      anfangAbw.length === 0
        ? mitKomma > 0
          ? `${mitKomma} mit Komma`
          : "0 Konten mit Komma-Anfangssaldo — Komma-Pfad ungeprüft"
        : anfangAbw.join(" · "),
    );

    const createdAbw = abw("created");
    record("created unverändert (Sperrliste)", createdAbw.length === 0, createdAbw.join(" · "));

    const userAbw = abw("userSection");
    const spurNoch = nachher.get(markierteNotiz ?? "")?.userSection?.includes(SPUR) ?? false;
    record(
      "Eigener Abschnitt überlebt zeichengenau (samt gesetzter Spur)",
      userAbw.length === 0 && spurNoch,
      userAbw.length === 0 && spurNoch
        ? `${mitUserSection} Abschnitte, Spur intakt`
        : [spurNoch ? "" : "Spur verschwunden", ...userAbw].filter(Boolean).join(" · "),
    );

    const fremdAbw = abw("fremdeFelder");
    const fremdAnzahl = [...vorher.values()].reduce((n, s) => n + Object.keys(s.fremdeFelder).length, 0);
    record(
      "Fremde Frontmatter-Felder überleben",
      fremdAbw.length === 0 && fremdAnzahl > 0,
      fremdAbw.length === 0
        ? fremdAnzahl > 0
          ? `${fremdAnzahl} Felder geprüft`
          : "0 fremde Felder im Fixture — Erhaltungspfad ungeprüft"
        : fremdAbw.join(" · "),
    );

    const marker = [...nachher.values()].filter((s) => s.full.includes("<!-- BEGIN: AUTO-GENERATED -->")).length;
    record("Alle Konto-Notizen tragen den Marker-Block", marker === nachher.size, `${marker}/${nachher.size}`);
    console.log("");

    console.log("── Erzeugte Dateien");
    const journal = await readNote(cdp, `${root}/Ledger/journal.ledger`);
    record(
      "journal.ledger ist da und nicht leer",
      journal !== null && journal.length > 1000,
      journal === null ? "fehlt" : `${journal.length} Zeichen`,
    );

    const opening = await readNote(cdp, `${root}/Ledger/opening_balances.ledger`);
    const eroeffnungen = (opening?.match(/^\d{4}-\d{2}-\d{2} \* Eröffnungsbilanz/gm) ?? []).length;
    const fehlt = (opening?.match(/fehlt —/g) ?? []).length;
    record(
      "opening_balances.ledger trägt Eröffnungsbuchungen",
      eroeffnungen > 0,
      `${eroeffnungen} Buchungen`,
    );
    record(
      "…und keine „fehlt\"-Zeilen (Komma-Schreibweise gelesen)",
      fehlt === 0,
      fehlt === 0 ? "alle Anfangssalden gelesen" : `${fehlt} Konten ohne Wert`,
    );

    const vertragOrdner = `${root}/20-Verträge`;
    const vertragPfad = await cdp.evaluate<string | null>(`
      const f = app.vault.getMarkdownFiles()
        .map((x) => x.path)
        .filter((p) => p.startsWith(${JSON.stringify(vertragOrdner + "/")}))
        .sort();
      for (const p of f) {
        const file = app.vault.getAbstractFileByPath(p);
        const text = await app.vault.read(file);
        if (text.includes("Tx-Stichprobe")) return p;
      }
      return null;
    `);
    if (vertragPfad === null) {
      // Das Fixture trägt `vertraege.yaml` mit einem Vertrag; fehlt die Notiz, wurde der Gegenstand
      // nicht erreicht — nicht „nicht anwendbar".
      const grund = "keine Vertrags-Notiz mit Stichprobe nach dem Import (vertraege.yaml im Fixture?)";
      unmeasured("Vertrags-Notiz hat Stichprobe und Vertragsdaten", grund);
      unmeasured("…mit escaptem Alias-Trenner in der Tabelle", grund);
    } else {
      const vertrag = (await readNote(cdp, vertragPfad)) ?? "";
      record(
        "Vertrags-Notiz hat Stichprobe und Vertragsdaten",
        vertrag.includes("Tx-Stichprobe") && vertrag.includes("## Vertragsdaten"),
        // Das Diagramm („Betrags-Verlauf“) braucht Buchungen aus zwei Monaten; das Fixture hat nur August.
        `${vertragPfad.split("/").pop() ?? ""} (Diagramm im Fixture nicht erreichbar: ein Monat)`,
      );
      record(
        "…mit escaptem Alias-Trenner in der Tabelle",
        vertrag.includes("\\|"),
        "Tabellenzelle bleibt heil",
      );
    }
    console.log("");

    // Berichte (E5): eine Notiz je Periode mit Buchungen. Die Soll-Zahl stammt aus dem geschriebenen Journal,
    // nicht aus einer Konstante — das Fixture verschiebt seine Daten mit dem Stichtag.
    const tage = [...(journal ?? "").matchAll(/^(\d{4})-(\d{2})-\d{2} /gm)];
    const monate = new Set(tage.map((m) => `${m[1]}-${m[2]}`));
    const quartale = new Set(tage.map((m) => `${m[1]}-Q${Math.floor((Number(m[2]) - 1) / 3) + 1}`));
    const jahre = new Set(tage.map((m) => m[1]));
    const berichteNach = await leseBerichte(cdp, root);
    const soll = [monate.size, quartale.size, jahre.size];
    const ist = BERICHT_ORDNER.map(({ ordner }) => [...berichteNach.keys()].filter((p) => p.startsWith(`${root}/${ordner}/`)).length);
    const schlecht = [...berichteNach.entries()].filter(([pfad, text]) => {
      const art = BERICHT_ORDNER.find(({ ordner }) => pfad.startsWith(`${root}/${ordner}/`))?.art;
      return !(text.includes(`kategorie: ${art}`) && text.includes("<!-- BEGIN: AUTO-GENERATED -->") && text.includes("## 📊 Gesamt-Sicht"));
    });
    const berichteOk = soll[0] > 0 && ist.every((n, i) => n === soll[i]) && schlecht.length === 0;
    record(
      "Berichte entstehen im Import: ein Monat, Quartal und Jahr je Periode mit Buchungen",
      berichteOk,
      berichteOk
        ? `${ist[0]} Monat(e), ${ist[1]} Quartal(e), ${ist[2]} Jahr(e)`
        : `Soll ${soll.join("/")} (Monate/Quartale/Jahre), ist ${ist.join("/")}${schlecht.length > 0 ? `, ohne Gerüst: ${schlecht.map(([p]) => p.split("/").pop()).join(", ")}` : ""}`,
    );
    console.log("");

    // Dimensions-Notizen (E6): je Hauptkategorie mit Buchungen eine Notiz. Die Soll-Menge stammt aus den Konten
    // der Buchungen im geschriebenen Journal und der Kategorie-Tabelle des Kerns, nicht aus einer Konstante.
    const dimensionenNach = await leseDimensionen(cdp, root);
    const sollKategorien = kategorieMapping(FIXTURE_WURZELN).filter(([, prefix]) =>
      (journal ?? "").split("\n").some((zeile) => zeile.trimStart().startsWith(prefix)),
    ).map(([suffix]) => suffix);
    const istOrdner = (ordner: string): string[] =>
      [...dimensionenNach.keys()].filter((p) => p.startsWith(`${root}/${ordner}/`)).map((p) => p.split("/").pop() ?? p);
    const istKategorien = istOrdner("45-Kategorien").map((n) => n.replace(/\.md$/, "")).sort();
    const schlechtD = [...dimensionenNach.entries()].filter(([pfad, text]) => {
      const art = DIMENSION_ORDNER.find(({ ordner }) => pfad.startsWith(`${root}/${ordner}/`))?.art;
      return !(text.includes(`note_type: ${art}`) && text.includes("<!-- BEGIN: AUTO-GENERATED -->") && text.includes("## 📊 Aggregat-Übersicht"));
    });
    const kategorienOk = sollKategorien.length > 0 && JSON.stringify(istKategorien) === JSON.stringify([...sollKategorien].sort());
    const dimOk = kategorienOk && istOrdner("50-Tx-Typen").length > 0 && schlechtD.length === 0;
    record(
      "Dimensions-Notizen entstehen im Import: je Kategorie mit Buchungen eine Notiz, dazu Tx-Typen",
      dimOk,
      dimOk
        ? `${istKategorien.length} Kategorie(n), ${istOrdner("60-Empfänger").length} Empfänger, ${istOrdner("50-Tx-Typen").length} Tx-Typ(en)`
        : `Soll Kategorien ${sollKategorien.join(",")} ist ${istKategorien.join(",")}${schlechtD.length > 0 ? `, ohne Gerüst: ${schlechtD.map(([p]) => p.split("/").pop()).join(", ")}` : ""}`,
    );
    console.log("");

    // Regel-Rümpfe (E7): jede Regel-Notiz des Vaults trägt nach dem Import den Marker-Block mit der Übersicht. Die
    // Frontmatter liest der Treiber vorher nicht gesondert; er prüft, dass `kategorie: categorizer-rule` oben noch steht.
    const regelnNach = await leseOrdner(cdp, root, [{ ordner: "55-Categorizer-Rules" }]);
    const regelNotizen = [...regelnNach.entries()].filter(([, text]) => text.startsWith("---\n") && text.includes("kategorie: categorizer-rule"));
    const ohneRumpf = regelNotizen.filter(([, text]) => !(text.includes("<!-- BEGIN: AUTO-GENERATED -->") && text.includes("## 🏷️ Rule-Übersicht")));
    const regelnOk = regelNotizen.length > 0 && ohneRumpf.length === 0;
    record(
      "Regel-Notizen bekommen im Import ihren Rumpf: Regel-Übersicht im Marker-Block, Frontmatter unberührt",
      regelnOk,
      regelnOk
        ? `${regelNotizen.length} Regel-Notiz(en) mit Rumpf`
        : regelNotizen.length === 0 ? "keine Regel-Notiz gefunden" : `ohne Rumpf: ${ohneRumpf.map(([p]) => p.split("/").pop()).join(", ")}`,
    );
    console.log("");

    // Sparziele (E7): das Fixture trägt `sparziele.yaml` mit einem Ziel auf dem Konto `pool`.
    const sparzieleNach = await leseOrdner(cdp, root, SPARZIEL_ORDNER);
    const ziel = [...sparzieleNach.entries()].find(([p]) => p.endsWith("/Notgroschen.md"))?.[1] ?? "";
    const sparzielOk =
      ziel.includes("kategorie: sparziel") &&
      ziel.includes("aktueller_stand_eur: null") &&
      ziel.includes("<!-- BEGIN: AUTO-GENERATED -->") &&
      ziel.includes("| ETA bei aktueller Sparrate | 2.8 J |") &&
      /gespart_auf:\n  - "\[\[[^\]]*\/10-Konten\/[^\]]+\]\]"/.test(ziel);
    record(
      "Sparziel-Notiz entsteht aus sparziele.yaml: Frontmatter, Kalkulation und Konto-Verweis",
      sparzielOk,
      sparzielOk ? "Notgroschen.md: Typ, ETA 2.8 J, Konto-Verweis" : ziel === "" ? "keine Notiz Notgroschen.md" : "Gerüst unvollständig",
    );
    console.log("");

    // Ein Wikilink in einer Frontmatter-Liste ist nur gequotet ein Link: Obsidian liest `- [[X]]` als verschachtelte Liste
    // (gemessen 2026-10-25, 1.12.4). Die Gegenprobe legt eine Wegwerf-Notiz mit der rohen Form an; ohne sie wäre ein grüner
    // Punkt nicht von „Obsidian löst auch die rohe Form auf" zu unterscheiden (CORE-TEST-20).
    const zielPfad = [...sparzieleNach.keys()].find((p) => p.endsWith("/Notgroschen.md")) ?? "";
    const linkMessung = await cdp.evaluate<{ echt: number; aufgeloest: number; ziel: string; roh: number; rohBereit: boolean }>(`
      const f = app.vault.getAbstractFileByPath(${JSON.stringify(zielPfad)});
      if (!f) return { echt: 0, aufgeloest: 0, ziel: "", roh: 0, rohBereit: false };
      const cache = app.metadataCache.getFileCache(f);
      const echte = (cache?.frontmatterLinks ?? []).filter((l) => l.key.startsWith("gespart_auf"));
      const ziel = echte[0]?.link ?? "";
      const aufgeloest = Object.keys(app.metadataCache.resolvedLinks[f.path] ?? {}).length;
      const probe = "gui-smoke-wikilink-roh.md";
      let roh = -1, rohBereit = false;
      try {
        const alt = app.vault.getAbstractFileByPath(probe);
        if (alt) await app.vault.delete(alt);
        const g = await app.vault.create(probe, "---\\nl:\\n  - [[" + ziel + "]]\\n---\\nText\\n");
        for (let i = 0; i < 40 && !rohBereit; i++) {
          await new Promise((r) => setTimeout(r, 100));
          const c = app.metadataCache.getFileCache(g);
          if (c?.frontmatter) { rohBereit = true; roh = (c.frontmatterLinks ?? []).length; }
        }
      } finally {
        const g2 = app.vault.getAbstractFileByPath(probe);
        if (g2) await app.vault.delete(g2);
      }
      return { echt: echte.length, aufgeloest, ziel, roh, rohBereit };
    `);
    const linkOk = linkMessung.echt >= 1 && linkMessung.aufgeloest >= 1 && linkMessung.rohBereit && linkMessung.roh === 0;
    record(
      "Wikilink in der Frontmatter-Liste ist ein echter Link (Gegenprobe: roh ist er keiner)",
      linkOk,
      linkOk
        ? `gespart_auf: ${linkMessung.echt} Link(s) im Cache, ${linkMessung.aufgeloest} aufgelöst · rohe Gegenprobe: ${linkMessung.roh} Links`
        : !linkMessung.rohBereit
          ? "Gegenprobe nicht gemessen: Cache der Wegwerf-Notiz blieb leer"
          : linkMessung.roh !== 0
            ? `Gegenprobe greift nicht: die rohe Form ergibt ${linkMessung.roh} Link(s)`
            : `gespart_auf: ${linkMessung.echt} Link(s), ${linkMessung.aufgeloest} aufgelöst`,
    );
    console.log("");

    // Import-Report (E7): liegt neben dem Journal und trägt die Abschnitte, die jedem Bestand gehören.
    const reportPfad = `${root}/Ledger/import_report.md`;
    const reportNach = (await readNote(cdp, reportPfad)) ?? "";
    const reportOk =
      reportNach.includes("kategorie: report") &&
      reportNach.includes("## 1. Zusammenfassung") &&
      reportNach.includes("✓ Alle Konten Cent-genau validiert.") &&
      reportNach.includes("## 8. Generierte/aktualisierte Konto-Notes") &&
      reportNach.includes("<!-- BEGIN: AUTO-GENERATED -->");
    record(
      "Import-Report entsteht neben dem Journal: Zusammenfassung, Validierung und Konto-Notes",
      reportOk,
      reportOk ? `import_report.md (${reportNach.length} Zeichen)` : reportNach === "" ? "keine import_report.md" : "Gerüst unvollständig",
    );
    console.log("");

    console.log("── Idempotenz (der Grund, warum dieser Smoke schreiben darf)");
    const vorZweitem = new Map<string, string>();
    for (const pfad of kontoPfade) vorZweitem.set(pfad, (await readNote(cdp, pfad)) ?? "");
    const openingVor = opening ?? "";

    await runImport(cdp);

    const drift: string[] = [];
    for (const pfad of kontoPfade) {
      if ((await readNote(cdp, pfad)) !== vorZweitem.get(pfad)) drift.push(pfad.split("/").pop() ?? pfad);
    }
    record(
      "Zweiter Lauf lässt Konto-Notizen byte-gleich",
      drift.length === 0,
      drift.length === 0 ? `${kontoPfade.length} Notizen` : `Drift in: ${drift.join(", ")}`,
    );
    const openingNach = (await readNote(cdp, `${root}/Ledger/opening_balances.ledger`)) ?? "";
    record(
      "…und die Eröffnungsbilanz ebenso",
      openingNach === openingVor,
      openingNach === openingVor ? "byte-gleich" : "ABWEICHUNG",
    );
    const berichteZweiter = await leseBerichte(cdp, root);
    const berichteDrift = [...berichteNach.entries()]
      .filter(([pfad, text]) => berichteZweiter.get(pfad) !== text)
      .map(([pfad]) => pfad.split("/").pop() ?? pfad);
    const berichteIdem = berichteNach.size > 0 && berichteDrift.length === 0 && berichteZweiter.size === berichteNach.size;
    record(
      "…und die Berichte ebenso",
      berichteIdem,
      berichteIdem ? `${berichteNach.size} Berichte byte-gleich` : `Drift in: ${berichteDrift.join(", ") || "Dateimenge"}`,
    );
    const regelnZweiter = await leseOrdner(cdp, root, [{ ordner: "55-Categorizer-Rules" }]);
    const regelnDrift = [...regelnNach.entries()].filter(([pfad, text]) => regelnZweiter.get(pfad) !== text).map(([pfad]) => pfad.split("/").pop() ?? pfad);
    record(
      "…und die Regel-Notizen ebenso",
      regelnNach.size > 0 && regelnDrift.length === 0,
      regelnDrift.length === 0 ? `${regelnNach.size} Notizen byte-gleich` : `Drift in: ${regelnDrift.join(", ")}`,
    );
    const reportZweiter = (await readNote(cdp, reportPfad)) ?? "";
    record("…und der Import-Report ebenso", reportNach !== "" && reportZweiter === reportNach, reportZweiter === reportNach ? "byte-gleich" : "ABWEICHUNG");
    const sparzieleZweiter = await leseOrdner(cdp, root, SPARZIEL_ORDNER);
    const sparzielDrift = [...sparzieleNach.entries()].filter(([pfad, text]) => sparzieleZweiter.get(pfad) !== text).map(([pfad]) => pfad.split("/").pop() ?? pfad);
    record(
      "…und die Sparziel-Notizen ebenso",
      sparzieleNach.size > 0 && sparzielDrift.length === 0,
      sparzielDrift.length === 0 ? `${sparzieleNach.size} Notiz(en) byte-gleich` : `Drift in: ${sparzielDrift.join(", ")}`,
    );
    const dimensionenZweiter = await leseDimensionen(cdp, root);
    const dimDrift = [...dimensionenNach.entries()]
      .filter(([pfad, text]) => dimensionenZweiter.get(pfad) !== text)
      .map(([pfad]) => pfad.split("/").pop() ?? pfad);
    const dimIdem = dimensionenNach.size > 0 && dimDrift.length === 0 && dimensionenZweiter.size === dimensionenNach.size;
    record(
      "…und die Dimensions-Notizen ebenso",
      dimIdem,
      dimIdem ? `${dimensionenNach.size} Notizen byte-gleich` : `Drift in: ${dimDrift.join(", ") || "Dateimenge"}`,
    );
    console.log("");

    console.log("── Die drei Pfade ohne Node-API (seit 0.3.0)");
    await bilanz.punkt("Import-Modal liest die Konten aus konten.yaml", () => pruefeKontenModal(cdp, root));
    await bilanz.punkt("CSV-Vorschau zählt neu und Duplikate", () => pruefeVorschau(cdp, root));
    await bilanz.punkt(CSV_ZURUECK_PUNKT, () => pruefeCsvZurueck(cdp, root));
    await bilanz.punkt(KONTONUMMER_PUNKT, () => pruefeBankText(cdp, root));
    await bilanz.punkt(
      "Regel anlegen sichert als Lauf; alte Schnappschüsse bleiben liegen; „Zurückholen“ nimmt die neue Regel wieder weg",
      () => pruefeSchnappschuss(cdp, root),
    );
    console.log("── Tab Regeln");
    await bilanz.punkt("Tab Regeln: Konflikte und unvollständige oben, Gruppen nach Konto mit Trefferzahl, veraltete getrennt", () => pruefeTabRegeln(cdp, root));
    await bilanz.punkt("Regel bearbeiten: „Abbrechen“ schreibt nichts, Bestätigen ändert die Notiz und zeigt den Neuaufbau-Hinweis", () => pruefeBearbeiten(cdp, root));
    for (const [modus, name] of [
      ["deprecate", "Zusammenführen (als veraltet markieren): Muster wird Alias, Zurückholen byte-gleich"],
      ["delete", "Zusammenführen (löschen): Muster wird Alias, Zurückholen byte-gleich"],
      ["archive", "Zusammenführen (archivieren): Quelle im Archivordner und veraltet, Zurückholen byte-gleich"],
    ] as const) {
      await bilanz.punkt(name, () => pruefeZusammenfuehren(cdp, root, modus, name));
    }
    await bilanz.punkt("Konto umbenennen: „Abbrechen“ schreibt nichts, Bestätigen ändert alle Regeln des Kontos", () => pruefeUmbenennen(cdp, root));
    for (const [art, name] of [
      ["Delete all", "Veraltete Regeln: „Abbrechen“ schreibt nichts, „Alle löschen“ lässt fremde Notizen stehen, Zurückholen byte-gleich"],
      ["Archive all", "Veraltete Regeln: „Alle archivieren“ verschiebt, Zurückholen byte-gleich"],
    ] as const) {
      await bilanz.punkt(name, () => pruefeVeraltete(cdp, root, art, name));
    }
    for (const [art, name] of [
      ["merge", "Zusammenführen (archivieren), Notizen verweisen absolut: Obsidian zieht nach, Zurückholen byte-gleich, kein Folgedialog"],
      ["archive", "Veraltete Regeln archivieren, Notizen verweisen absolut: Obsidian zieht nach, Zurückholen byte-gleich, kein Folgedialog"],
    ] as const) {
      await bilanz.punkt(name, () => pruefeVerlinkt(cdp, root, art, name));
    }
    await bilanz.punkt(EINSTELLUNGEN_PUNKT, () => pruefeEinstellungsgruppe(cdp).finally(() => schliesseEinstellungen(cdp)));
    await schliesseModale(cdp);
    await entferneRegelProben(cdp, root);
    await bilanz.punkt(OHNE_ASCII_PUNKT, () => pruefeOhneAscii(cdp, root));
    console.log("── Rückfrage vor dem Überschreiben");
    await bilanz.punkt("Neuaufbau fragt vorher; „Abbrechen“ schreibt nichts", () => pruefeRueckfrage(cdp, root));
    console.log("── Kontonummern und schmale Spalte");
    await bilanz.punkt(SCHREIBWEISEN_PUNKT, () => pruefeSchreibweisen(cdp, root));
    await bilanz.punkt(SCHMAL_PUNKT, () => pruefeSchmal(cdp));
    console.log("── Kategorien: Zeitrahmen");
    await bilanz.punkt("Kategorien — Zeitrahmen schränkt ein und reist in den Ledger-Filter", () => pruefeKategorien(cdp, root));
    // Bilder zuletzt: die Mobil-Emulation lädt die App neu.
    const bilderOrdner = args.value("bilder");
    if (bilderOrdner !== undefined) {
      await nimmBilder(cdp, root, bilderOrdner, "desktop", port, vault);
      const mobil = await mobilEin(cdp, async () => {
        const neu = await attachTo("workspace", port, vault);
        if (!neu) throw new Error("Nach emulateMobile kein Fenster");
        await bereiteInstanzVor(neu, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
        return neu;
      });
      try {
        await nimmBilder(mobil, root, bilderOrdner, "mobil", port, vault);
      } finally {
        // Beide Wechsel laden Obsidian neu: danach gilt nur eine frische Verbindung (das Aufräumen unten nutzt sie).
        await mobilAus(mobil);
        mobil.close();
        const zurueck = await attachTo("workspace", port, vault);
        if (!zurueck) throw new Error("Nach der Mobil-Emulation kein Fenster");
        await bereiteInstanzVor(zurueck, { pluginIds: [PLUGIN_ID], nurVault: vault, sprache: "en" });
        cdp = zurueck;
      }
    }
  } finally {
    // Nach Ctrl-C räumt das Abbruch-Modul auf, druckt die Bilanz und beendet den Prozess; dieser Zweig darf
    // dann weder ein zweites Mal aufräumen noch die Bilanz ein zweites Mal drucken.
    if (istAbgebrochen()) return;
    // Normalweg: das Byte-gleich-Protokoll bleibt hier, weil es einen erfolgreich DURCHGELAUFENEN Vorher-Wert
    // braucht, den der Abbruchschritt nicht sinnvoll verifizieren kann.
    if (root) await raeumeAuf(cdp, root).catch(() => undefined);
    if (markierteNotiz !== null && markierungVorher !== null) {
      await cdp
        .evaluate(`
          const file = app.vault.getAbstractFileByPath(${JSON.stringify(markierteNotiz)});
          if (file) await app.vault.modify(file, ${JSON.stringify(markierungVorher)});
          return true;
        `)
        .catch(() => undefined);
      const zurueck = await readNote(cdp, markierteNotiz).catch(() => null);
      console.log(
        zurueck === markierungVorher
          ? "\nSpur entfernt: Notiz byte-gleich zum Vorzustand."
          : "\n⚠️ Spur-Rücknahme ABWEICHUNG — Rettungskopie prüfen.",
      );
    }
    zustand();
    cdp.close();
  }

  const ab = bilanz.abschluss();
  if (ab.exitCode !== 0) {
    if (rettung) console.log(`\nRettungskopie steht: ${rettung}`);
  } else if (rettung !== null && !keepBackup) {
    // Bei grünem Lauf weg damit: der Vault ist kein Ablageort für Testfixturen, und
    // eine Kopie pro Lauf summiert sich still. Bei rot bleibt sie stehen — dann ist sie
    // der Rückweg und ihr Pfad steht oben.
    execFileSync("rm", ["-rf", rettung]);
    console.log("Rettungskopie entfernt (Lauf war grün).");
  } else if (rettung !== null) {
    console.log(`Rettungskopie behalten: ${rettung}`);
  }
}

runDriver(main);
