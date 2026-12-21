/**
 * Aufnahme-Treiber für die README-Bilder — fährt den Vertrag aus `docs/images/README.md`
 * gegen ein **laufendes** Obsidian, statt die Bilder von Hand zu klicken.
 *
 * Brücke, Aufnahme-Primitive und Fixture→Vault liegen zentral im Dach
 * (`obsidian-plugins/tools/obsidian-cdp/`); hier steht nur das Rezept. Der Import geht zwei
 * Ebenen hoch wie in den anderen Plugins (bis 2026-09-14 drei, solange das Repo im
 * Container `finance-ledger-plugin/` lag).
 *
 * ## Ablauf
 *
 * ⚠️ **Dieses Rezept braucht einen frischen Start je Bild** — jeder Lauf hinterlässt Zustand.
 * Auf der **regulären** Instanz wäre das ein Quit, der die Sitzung einer fremden Session
 * zerstört (offene Fenster, laufende Indizierung, Messreihe); der eigene Lauf ist danach
 * sauber grün und der Schaden fällt nicht auf.
 *
 * **Deshalb läuft dieser Treiber auf einer ZWEITINSTANZ.** Die Sperre hängt am Profil, nicht
 * am Rechner (gemessen 2026-09-02, Dach-`AGENTS.md`): eigenes `--user-data-dir`, eigener Port,
 * fertig — dann ist die Frage „wer hängt gerade an Obsidian" gegenstandslos. Ein Port ist frei
 * zu wählen, solange ihn niemand hört (`lsof -nP -iTCP:<port> -sTCP:LISTEN`); 9333 ist im
 * Workspace bereits vergeben.
 *
 * ```bash
 * # 1) Vault bauen (kein CDP, kein laufendes Obsidian nötig)
 * npm run build && npm run shots -- --setup
 *
 * # 2) Den EIGENEN Build in den Aufnahme-Vault legen — `shots` baut und deployt NICHT selbst,
 * #    es fotografiert, was im Vault installiert ist.
 * OBSIDIAN_PLUGIN_DIR="$STAGING_VAULTS_DIR/finance-ledger/.obsidian/plugins/finance-ledger" \
 *   npm run deploy
 *
 * # 3) Zweitinstanz mit eigenem Profil starten (Port frei wählen: lsof -nP -iTCP:<port> -sTCP:LISTEN)
 * UD=/tmp/obs-test-finance-ledger; mkdir -p "$UD"
 * cp ~/Library/Application\ Support/obsidian/obsidian-*.asar "$UD"/   # aktuelle Version, sonst 1.12.4
 * #    ⚠️ Den Vault NICHT über einen obsidian://-Link öffnen — der geht an die REGULÄRE
 * #    Instanz, die den Protokoll-Handler hält. Ein frisches Profil erfährt seinen Vault
 * #    über die eigene obsidian.json (Oberfläche Englisch: "language":"en"), und die liest
 * #    Obsidian nur BEIM START — also schreiben, DANN starten:
 * #
 * #      {"vaults":{"<id>":{"path":"<STAGING_VAULTS_DIR>/finance-ledger","ts":0,"open":true}},"language":"en"}
 * #
 * /Applications/Obsidian.app/Contents/MacOS/Obsidian \
 *   --user-data-dir="$UD" --remote-debugging-port=<port> &
 * #    Vertrauensdialog und Restricted Mode hebt `bereiteInstanzVor` aus der Brücke auf
 * #    (der GUI-Smoke `npm run smoke:gui` ruft sie; ohne sie zeigt jedes Bild eine leere Seitenleiste).
 *
 * # 4) Aufnehmen
 * npm run shots -- --port <port>
 * npm run shots -- --port <port> --only settings.png
 * ```
 *
 * ⚠️ **Der CDP-Lock bleibt trotzdem die Eintrittskarte** — er sieht den Port nicht, sondern den
 * Kommandotext, und blockt ohne Halter genauso wie bei fremdem Halter:
 *
 * ```bash
 * python3 ~/.claude/hooks/obsidian-cdp-lock.py acquire --label finance-ledger \
 *   --exclusive focus --intent "README-Bilder aufnehmen (Zweitinstanz, Port <port>)"
 * # … Lauf …
 * python3 ~/.claude/hooks/obsidian-cdp-lock.py release
 * ```
 *
 * `--exclusive focus` und nicht `quit-reload`: ein fremdes `activate` reißt das Fenster nach
 * vorn und zerschießt eine laufende Aufnahme, und `quit-reload` deckt den Fokus nicht ab.
 *
 * ## Was hier anders ist als im Referenz-Rezept
 *
 * Der Finance-Hub lebt in der **rechten Sidebar** (`getRightLeaf`), nicht im Hauptbereich.
 * Alle Panel-Bilder brauchen deshalb eine verbreiterte Sidebar — und `setSize` wirkt
 * asynchron: eine Box, die während der Layout-Animation gemessen wird, hat die richtige
 * Größe an der falschen Stelle. Deshalb wartet `sidebarBreit` auf **Ruhe** (zwei gleiche
 * Messungen), nicht auf eine Sekundenzahl.
 */

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, env } from "node:process";

import {
  attachTo,
  Cdp,
  pollUntil,
  bereiteInstanzVor,
  releaseAlwaysOnTop,
  requireUntil,
  requireVisible,
} from "../../../tools/obsidian-cdp/cdp.js";
import {
  boxOf,
  capture,
  setWindowSize,
  writeShot,
  type Rect,
  type ShotOptions,
} from "../../../tools/obsidian-cdp/shot.js";
import { buildVault, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";

const PLUGIN_ID = "finance-ledger";
const REPO_NAME = "finance-ledger";
const OUT_DIR = "docs/images";
const CAPTURE_WIDTH = 1200;
const THUMB_WIDTH = 380;
const FENSTER_BREITE = 1440;
const FENSTER_HOEHE = 900;
/** Breite der rechten Sidebar für die Panel-Bilder. */
const PANEL_BREITE = 760;
/** Container des Hub-Blatts — Obsidian-Standard, unabhängig von eigenen CSS-Klassen. */
const HUB = '.workspace-leaf-content[data-type="finance-hub"]';

interface Shot {
  name: string;
  klasse: "hero" | "feature" | "detail";
  run(cdp: Cdp): Promise<Rect | null>;
  /** Läuft nach der Aufnahme, auch wenn sie scheitert: stellt zurück, was `run` verändert hat (Fenstergröße). */
  nachher?(cdp: Cdp): Promise<void>;
}

/**
 * Den Finanzordner einstellen — ohne ihn zeigt jedes Panel nur den Hinweis
 * „Configure your finance project folder".
 *
 * `buildVault` löscht `data.json` bewusst, um den Auslieferungszustand herzustellen. Für
 * ein Plugin, das ohne Konfiguration gar nichts anzeigen **kann**, ist das der falsche
 * Ausgangspunkt: der erste Lauf lieferte sechs Bilder, die zu 92 % aus leerer Fläche
 * bestanden und trotzdem als Erfolg gemeldet wurden. Der Treiber richtet deshalb ein,
 * was der Nutzer auch einrichten müsste — und lädt das Plugin danach neu, damit die
 * Views wirklich neu bauen (ein gesetzter Wert ist kein hergestellter Zustand).
 *
 * `pluginData` statt `settings`: so heißt das Feld in diesem Plugin (`obsidian/app.ts` der App).
 */
async function finanzordnerEinstellen(cdp: Cdp, ordner: string): Promise<void> {
  await cdp.evaluate(`
    const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    const alt = (await plugin.loadData()) ?? {};
    await plugin.saveData({ ...alt, financeRoot: ${JSON.stringify(ordner)} });
    await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
    await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
    return true;
  `);
  const steht = await pollUntil<string>(
    cdp,
    `
      const plugin = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return plugin?.pluginData?.financeRoot || null;
    `,
    15_000,
  );
  if (steht === null) {
    throw new Error(
      "Finanzordner ließ sich nicht einstellen — jedes Panel bliebe leer. " +
        "Läuft das Plugin im Aufnahme-Vault?",
    );
  }
}

/**
 * Obsidians Statusleiste schwebt über der rechten Sidebar und klebt sonst in jeder
 * Panel-Aufnahme in der Ecke. Sie gehört dem Wirt, nicht dem Plugin.
 */
async function statusleisteAus(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    if (!document.getElementById("shots-style")) {
      const s = document.createElement("style");
      s.id = "shots-style";
      s.textContent = ".status-bar { display: none !important; }";
      document.head.appendChild(s);
    }
    return true;
  `);
}

/**
 * Hub öffnen und den gewünschten Reiter zeigen.
 *
 * `requireUntil` statt `pollUntil`: bleibt der Hub aus, lieferte `pollUntil` still `null`,
 * der Lauf ginge weiter und das Bild zeigte den **vorigen** Reiter — bei fünf Panel-Bildern
 * aus derselben Sidebar sieht das aus wie ein echtes Bild und ist keines. Ein Timeout muss
 * hier den Lauf abbrechen, nicht ein falsches Motiv durchreichen.
 */
async function hubTab(cdp: Cdp, tab: string): Promise<void> {
  await cdp.evaluate(`
    app.commands.executeCommandById(${JSON.stringify(`${PLUGIN_ID}:${tab}`)});
    return true;
  `);
  await requireUntil(
    cdp,
    `document.querySelector(${JSON.stringify(HUB)})`,
    `Hub-Blatt kam nach dem Befehl "${PLUGIN_ID}:${tab}" nicht zustande — ` +
      "läuft das Plugin im Aufnahme-Vault, und ist der Finanzordner gesetzt?",
    15_000,
  );
}

/**
 * Rechte Sidebar verbreitern und auf Layout-Ruhe warten.
 *
 * `setSize` wirkt asynchron; wer sofort misst, bekommt die Box der alten Breite. Zwei
 * gleiche Messungen hintereinander sind das Signal, dass die Animation durch ist.
 *
 * ⚠️ **Warum hier abgebrochen wird und nicht stillschweigend weitergemacht.** Die Bedingung
 * ist eine *Ruhe*-Heuristik, und die kann legitim mal nicht eintreten — das spricht auf den
 * ersten Blick gegen einen harten Abbruch. Es überwiegt aber, was ein Weiterlaufen bedeutet:
 * der Ausschnitt nimmt die Breite **vom Blatt**, ein Bild mitten in der Layout-Animation hat
 * also die richtige Größe an der falschen Stelle und besteht danach jede Prüfung. Deshalb
 * Abbruch — aber **mit der letzten gemessenen Breite in der Meldung**, damit unterscheidbar
 * bleibt, ob die Animation nur langsam war (Wert nahe am Ziel) oder die Sidebar gar nicht
 * aufging (Wert weit darunter). `requireUntil` kann das nicht liefern, deshalb von Hand.
 */
async function sidebarBreit(cdp: Cdp, breite: number): Promise<void> {
  await cdp.evaluate(`
    app.workspace.rightSplit.setSize(${breite});
    return true;
  `);
  const ruhig = await pollUntil<boolean>(
    cdp,
    `
      const el = document.querySelector(${JSON.stringify(HUB)});
      if (!el) return null;
      const jetzt = Math.round(el.getBoundingClientRect().width);
      const vorher = window.__shotsBreite;
      window.__shotsBreite = jetzt;
      // Ruhe allein genügt nicht, und ein einmaliges setSize auch nicht: das erste im frischen Profil griff nicht
      // (Hero 2026-11-18: Sidebar blieb bei 300 statt 820 px, zwei gleiche Messungen in Folge). Solange die Breite
      // fehlt, wird sie erneut gesetzt; erst Ruhe bei erreichter Breite zählt.
      if (jetzt < ${breite} * 0.85) {
        app.workspace.rightSplit.setSize(${breite});
        return null;
      }
      return vorher === jetzt ? true : null;
    `,
    10_000,
    250,
  );
  if (ruhig) return;
  const gemessen = await cdp.evaluate<number | null>(
    `return window.__shotsBreite ?? null;`,
  );
  throw new Error(
    `Sidebar kam in 10s nicht zur Ruhe (angefordert ${breite}px, zuletzt gemessen ` +
      `${gemessen ?? "nichts"}px). Ein Bild aus der laufenden Layout-Animation hätte die ` +
      "richtige Größe an der falschen Stelle.",
  );
}

/**
 * Ausschnitt des Hub-Panels: **Breite vom Blatt, Höhe vom Inhalt.**
 *
 * Der Blatt-Container ist so hoch wie das Fenster — mit ihm allein besteht die untere
 * Hälfte jedes Panel-Bildes aus toter Fläche (gemessen: 92 % identische Zeilen). Der
 * Inhalt allein wiederum ist schmaler als das Blatt und liefert einen Ausschnitt mit
 * Fremdrand. Deshalb zwei Quellen, je für die Achse, die sie richtig kennen.
 */
async function panelBox(cdp: Cdp): Promise<Rect | null> {
  await statusleisteAus(cdp);
  return cdp.evaluate<Rect | null>(`
    const blatt = document.querySelector(${JSON.stringify(HUB)});
    if (!blatt) return null;
    const r = blatt.getBoundingClientRect();
    // Unterkante des letzten Elements, das WIRKLICH etwas zeigt. Über alle Kinder zu
    // gehen half nicht: leere Wrapper reichen bis zum Blattende, und die Messung ergab
    // wieder die volle Fensterhöhe (75–84 % tote Fläche im zweiten Lauf). Blattknoten
    // mit Text sind das ehrliche Maß.
    const zeigtEtwas = (el) => {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || b.bottom > r.bottom + 1) return false;
      return el.children.length === 0 && el.textContent.trim().length > 0;
    };
    const unten = [...blatt.querySelectorAll("*")]
      .filter(zeigtEtwas)
      .reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), r.top);
    const hoehe = Math.max(120, Math.min(unten + 12, r.bottom) - r.top);
    return { x: r.x, y: r.y, width: r.width, height: hoehe };
  `);
}

const SHOTS: Shot[] = [
  {
    name: "hero.png",
    klasse: "hero",
    async run(cdp) {
      // Das ganze Fenster: der Hub allein erklärt nicht, dass das in Obsidian lebt.
      // Links eine echte Notiz statt des leeren „New tab" — sonst zeigt das Hauptbild
      // zur Hälfte Obsidians Startbildschirm.
      await cdp.evaluate(`
        const datei = app.vault.getMarkdownFiles().find((f) => f.path.includes("10-Konten"));
        if (datei) await app.workspace.getLeaf(false).openFile(datei, { state: { mode: "preview" } });
        return true;
      `);
      // Der Filter des Ledger-Tabs liegt im localStorage des PROFILS (`finance:filterState`) und überlebt
      // Läufe: der GUI-Smoke setzt über den Kategorie-Klick einen Datumsfilter, und das Hero zeigte danach
      // eine leere Tabelle. Das Rezept setzt den Zustand, den es zeigen will, selbst (CORE-TEST-21).
      await cdp.evaluate(`
        app.saveLocalStorage("finance:filterState", JSON.stringify({ dateFrom: "", dateTo: "", counterparty: "", account: "", tags: "" }));
        return true;
      `);
      await hubTab(cdp, "open-ledger-viewer");
      await sidebarBreit(cdp, 820);
      await statusleisteAus(cdp);
      return null;
    },
  },
  {
    name: "dashboard.png",
    klasse: "feature",
    async run(cdp) {
      await hubTab(cdp, "open-finance-dashboard");
      await sidebarBreit(cdp, PANEL_BREITE);
      return panelBox(cdp);
    },
  },
  {
    name: "balances.png",
    klasse: "feature",
    async run(cdp) {
      await hubTab(cdp, "open-saldo-overview");
      await sidebarBreit(cdp, PANEL_BREITE);
      return panelBox(cdp);
    },
  },
  {
    name: "categories.png",
    klasse: "feature",
    async run(cdp) {
      await hubTab(cdp, "open-category-overview");
      await sidebarBreit(cdp, PANEL_BREITE);
      return panelBox(cdp);
    },
  },
  {
    name: "triage.png",
    klasse: "feature",
    /**
     * Eigene Fensterhöhe: Die Summenzeile dieses Panels klebt am **unteren** Rand. Bei
     * voller Fensterhöhe misst jede Inhaltsmessung bis zu ihr — und dazwischen steht
     * Leere (gemessen: 64 % des Bildes). Ein Randscan findet das nicht, weil unten etwas
     * steht. Also das Fenster so hoch machen, wie der Inhalt ist.
     *
     * **Das Fenster bleibt klein, bis aufgenommen ist** (gemessen 2026-10-26, Obsidian 1.14.5, sauberer Vault): das Rezept stellte
     * es vor der Aufnahme auf 900 px zurück. Die Box (40…380 px) galt aber nur im kleinen Fenster; im großen klebt die
     * Summenzeile am unteren Rand (Unterkante bei 862 px), und die Box zeigte vier Zeilen und Leere darunter, ohne die Summenzeile
     * (23 % bis 29 % identische Zeilen). Jetzt setzt `nachher` das Fenster erst nach `capture` zurück.
     */
    async run(cdp) {
      await hubTab(cdp, "open-tbc-triage");
      await sidebarBreit(cdp, PANEL_BREITE);
      await setWindowSize(cdp, FENSTER_BREITE, 430);
      await new Promise((r) => setTimeout(r, 800));
      // Das Fenster bleibt klein, bis das Bild aufgenommen ist (`nachher`): die Box gilt nur in diesem Layout.
      return panelBox(cdp);
    },
    async nachher(cdp) {
      await setWindowSize(cdp, FENSTER_BREITE, FENSTER_HOEHE);
    },
  },
  {
    name: "settings.png",
    klasse: "feature",
    /**
     * Kein eigener Ausschnitt: Obsidians Einstellungen sind seit 1.13 ein **eigenes
     * Fenster** (URL `about:blank`, kein `window.app`). Im Workspace-Fenster findet
     * `.modal.mod-settings` nichts — und `capture` nimmt dann klaglos das ganze Fenster
     * auf, ein Bild, das jede Größenprüfung besteht und das Falsche zeigt (so geschehen
     * im zweiten Lauf am 2026-08-17).
     *
     * Aufgenommen wird unten in `settingsBild()` über `attachTo("settings", …)`. Dieser
     * Eintrag stellt nur den Zustand her und steht im Rezept, damit `--list` den Vertrag
     * vollständig zeigt.
     */
    async run() {
      // Das Einstellungen-Fenster schließt sich, sobald ein anderes den Fokus bekommt —
      // deshalb hier NICHT öffnen. Der Finanzordner steht bereits (main() setzt ihn vor
      // dem ersten Bild).
      return null;
    },
  },
];

/**
 * Der Einstellungen-Tab lebt in einem **eigenen Fenster** (Obsidian 1.13, URL
 * `about:blank`). Muster übernommen aus `calendar-notes/scripts/shots.ts::settingsBild`
 * (dort wiederum aus `3d-codeblocks`), 2026-09-02.
 *
 * Das Fenster schließt sich, sobald ein anderes den Fokus bekommt — deshalb passiert
 * alles in einem Zug: Werkstatt-Fenster öffnet den Tab, Verbindung dorthin schließen,
 * dann an das Einstellungen-Fenster andocken und aufnehmen.
 */
/**
 * Ausschnitt des Einstellungen-Tabs: **bis zur Unterkante des letzten VOLLSTÄNDIG sichtbaren
 * Abschnitts**, nicht bis zur Viewport-Kante.
 *
 * Der Tab scrollt (gemessen 2026-09-03: 1905px Inhalt bei 670px sichtbarer Höhe). Ein
 * Ausschnitt auf den Container endet deshalb hart am unteren Fensterrand — mitten in einer
 * Einstellung, was im README wie ein kaputtes Bild aussieht. Gemessen wird stattdessen der
 * letzte `.setting-item`, der noch ganz im sichtbaren Bereich liegt.
 */
async function einstellungsBox(cdp: Cdp): Promise<Rect | null> {
  return cdp.evaluate<Rect | null>(`
    const c = document.querySelector(".vertical-tab-content") ?? document.querySelector(".modal-content");
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const items = [...c.querySelectorAll(".setting-item")]
      .map((el) => ({ box: el.getBoundingClientRect(), heading: el.classList.contains("setting-item-heading") }))
      .filter((i) => i.box.height > 2);
    // Kante ist das erste Element, das NICHT mehr ganz sichtbar ist.
    let letzterGanzer = -1;
    for (let i = 0; i < items.length; i++) {
      if (items[i].box.bottom <= r.bottom - 4) letzterGanzer = i;
      else break;
    }
    // Endet der Schnitt auf einer Ueberschrift, stuende sie ohne ihren Abschnitt da —
    // dann lieber davor schneiden. (Gemessen 2026-09-03: "Vault paths" blieb als
    // Ueberschrift ohne Inhalt am unteren Bildrand stehen.)
    while (letzterGanzer >= 0 && items[letzterGanzer].heading) letzterGanzer--;
    const unten = letzterGanzer >= 0 ? items[letzterGanzer].box.bottom : r.bottom;
    return { x: r.x, y: r.y, width: r.width, height: Math.max(200, unten - r.y + 12) };
  `);
}

async function settingsBild(
  port: number,
  opts: ShotOptions,
): Promise<string> {
  const werkstatt = await attachTo("workspace", port, REPO_NAME);
  if (!werkstatt) return "settings.png — kein Werkstatt-Fenster gefunden";
  await werkstatt.evaluate(`
    app.setting.open();
    app.setting.openTabById(${JSON.stringify(PLUGIN_ID)});
    await new Promise((r) => setTimeout(r, 900));
    // Seit der Kit-Übersicht liegt „Amount display“ auf der Unterseite „Appearance“; die Startseite zeigt nur die Bereiche.
    const zeile = [...(app.setting.activeTab?.containerEl.querySelectorAll(".setting-item") ?? [])]
      .find((z) => z.querySelector(".setting-item-name")?.textContent === "Appearance");
    zeile?.click();
    await new Promise((r) => setTimeout(r, 900));
    return zeile !== undefined;
  `).then((offen) => {
    if (offen !== true) throw new Error("settings.png — die Unterseite „Appearance“ ist nicht erreichbar");
  });
  werkstatt.close();

  const fenster = await attachTo("settings", port, REPO_NAME);
  if (!fenster) return "settings.png — kein Einstellungen-Fenster gefunden";
  try {
    await requireVisible(fenster);
    // `.vertical-tab-content` ist der Inhaltsbereich OHNE die Tab-Liste am linken Rand —
    // die gehört dem Wirt, nicht dem Plugin. `.modal-content` ist der Rückfall für den
    // Fall, dass Obsidian die Struktur ändert.
    const box = await einstellungsBox(fenster);
    if (!box) return "settings.png — kein Inhaltsbereich im Einstellungen-Fenster";
    const png = await capture(fenster, box);
    return await writeShot(fenster, "settings.png", png, { ...opts, thumb: false });
  } finally {
    await releaseAlwaysOnTop(fenster).catch(() => undefined);
    await fenster.evaluate("window.close(); return true;").catch(() => undefined);
    fenster.close();
  }
}

function flag(name: string): string | undefined {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

/**
 * Aufnahmesprache setzen und den Vorwert zurückmelden.
 *
 * `localStorage["language"]` gilt **app-weit**, nicht pro Vault — bleibt sie stehen,
 * startet auch der Arbeits-Vault in der Aufnahmesprache.
 */
async function spracheSetzen(cdp: Cdp, wert: string): Promise<string> {
  return cdp.evaluate<string>(`
    const vorher = window.localStorage.getItem("language") ?? "";
    window.localStorage.setItem("language", ${JSON.stringify(wert)});
    return vorher;
  `);
}

async function main(): Promise<void> {
  const repoRoot = cwd();
  const outDir = join(repoRoot, OUT_DIR);

  if (argv.includes("--list")) {
    for (const s of SHOTS) console.log(`  ${s.klasse.padEnd(8)} ${s.name}`);
    return;
  }

  if (argv.includes("--setup")) {
    const vaultDir = stagingVaultDir(REPO_NAME);
    console.log(`Aufnahme-Vault: ${vaultDir}`);
    for (const zeile of buildVault({
      repoRoot,
      vaultDir,
      fixtureDir: join(repoRoot, "docs/images/fixture"),
      // Erzeugt das Journal relativ zu heute — mit festen Daten wäre die
      // Dashboard-Karte „current month" ab dem Folgemonat leer.
      generator: "make-ledger.mjs",
      pluginId: PLUGIN_ID,
    })) {
      console.log(`  ${zeile}`);
    }
    console.log(
      "\n⚠️  NICHT die laufende Obsidian-App quitten — dieses Rezept fährt gegen eine\n" +
        "    ZWEITINSTANZ mit eigenem Profil. Die Sperre hängt am --user-data-dir, nicht am\n" +
        "    Rechner (gemessen 2026-09-02); ein Quit auf der regulären Instanz zerstört die\n" +
        "    Sitzung einer fremden Session, während der eigene Lauf sauber grün bleibt.\n" +
        "\n  # Port frei wählen (lsof -nP -iTCP:<port> -sTCP:LISTEN), Profil je Repo:\n" +
        "  UD=/tmp/obs-test-finance-ledger; mkdir -p \"$UD\"\n" +
        "  cp ~/Library/Application\\ Support/obsidian/obsidian-*.asar \"$UD\"/\n" +
        `  # $UD/obsidian.json: {"vaults":{"<id>":{"path":"${vaultDir}","ts":0,"open":true}},"language":"en"}\n` +
        "  # (Obsidian liest die Datei nur beim Start — erst schreiben, dann starten)\n" +
        "  /Applications/Obsidian.app/Contents/MacOS/Obsidian \\\n" +
        "    --user-data-dir=\"$UD\" --remote-debugging-port=<port> &\n" +
        "\nVertrauensdialog und Restricted Mode hebt der Treiber beim Verbinden auf (bereiteInstanzVor).\n" +
        "\nDann aufnehmen mit:  npm run shots -- --port <port>\n" +
        "⚠️  Vorher den CDP-Lock nehmen (--exclusive focus) — er sieht den Port nicht,\n" +
        "    sondern den Kommandotext, und blockt ohne Halter genauso wie bei fremdem.",
    );
    return;
  }

  const portText = flag("--port") ?? env.SHOTS_PORT;
  if (portText === undefined) {
    // Kein Standardport: 9222 gehört der regulären Instanz, und ein Rezept, das dort stillschweigend
    // landet, fotografiert die Sitzung einer fremden Session.
    throw new Error("--port <n> fehlt (oder SHOTS_PORT). Es gibt keinen Standardport — Zweitinstanz laut Kopfkommentar starten.");
  }
  const port = Number(portText);
  const nur = flag("--only");
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const cdp = await attachTo("workspace", port, REPO_NAME);
  if (!cdp) {
    throw new Error(
      `Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.\n` +
        `Den Aufnahme-Vault öffnen: ${stagingVaultDir(REPO_NAME)}`,
    );
  }
  console.log(`Verbunden auf Port ${port}.`);
  // Frisches Profil: Vertrauensdialog bestätigen, Restricted Mode aufheben, Plugin laden.
  console.log(`Instanz: ${(await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME })).hinweis}`);

  // Außerhalb des try: die Sprache muss auch nach einem Abbruch zurück.
  let spracheVorher: string | null = null;

  try {
    const gefunden = await spracheSetzen(cdp, "en");
    // Nur merken, was NICHT schon die Aufnahmesprache ist. Beim zweiten Lauf steht dort
    // sonst „en" — der Treiber stellt dann auf seinen eigenen Eingriff zurück und meldet
    // das auch noch als Erfolg. Gemessen am 2026-08-17: danach startete der Arbeits-Vault
    // englisch, und die Ursache lag zwei Läufe zurück.
    spracheVorher = gefunden === "en" ? null : gefunden;
    if (spracheVorher !== null) {
      console.log(
        `Aufnahmesprache auf "en" gestellt (vorher: "${spracheVorher || "(leer)"}").\n` +
          "⚠️ Das wirkt erst nach einem Obsidian-Neustart. Steht die Oberfläche noch\n" +
          "   deutsch, jetzt neu starten und den Lauf wiederholen.",
      );
    }

    await finanzordnerEinstellen(cdp, "Finance");
    await setWindowSize(cdp, FENSTER_BREITE, FENSTER_HOEHE);
    const opts: ShotOptions = {
      outDir,
      captureWidth: CAPTURE_WIDTH,
      thumbWidth: THUMB_WIDTH,
    };

    for (const shot of SHOTS) {
      if (nur && shot.name !== nur) continue;
      // settings.png hat keinen eigenen Ausschnitt im Werkstatt-Fenster — der Tab lebt
      // in einem eigenen Fenster. Zustand herstellen, dann dort aufnehmen.
      if (shot.name === "settings.png") {
        await shot.run(cdp);
        console.log(`  ${await settingsBild(port, opts)}`);
        continue;
      }
      process.stdout.write(`  ${shot.name} … `);
      try {
        const box = await shot.run(cdp);
        const png = await capture(cdp, box ?? undefined);
        const hinweis = await writeShot(cdp, shot.name, png, {
          ...opts,
          thumb: shot.klasse === "detail",
        });
        console.log(hinweis);
      } finally {
        await shot.nachher?.(cdp);
      }
    }
  } finally {
    if (spracheVorher !== null) {
      await spracheSetzen(cdp, spracheVorher).catch(() => undefined);
      console.log(`\nSprache zurückgestellt auf "${spracheVorher || "(leer)"}".`);
    } else {
      console.log(
        "\n⚠️ Sprache steht weiter auf \"en\" — beim Start war sie das bereits, ein Vorwert\n" +
          "   war also nicht zu ermitteln. Sie gilt app-weit: vor dem nächsten Arbeitstag\n" +
          "   in einem beliebigen Vault zurückstellen (localStorage \"language\").",
      );
    }
    await cdp
      .evaluate(`document.getElementById("shots-style")?.remove(); return true;`)
      .catch(() => undefined);
    cdp.close();
  }
}

main().catch((error: unknown) => {
  console.error(`\nAbbruch: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
