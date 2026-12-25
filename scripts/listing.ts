/**
 * Aufnahmen für die Store-Bilder und den Clip: dunkel, ohne Seitenleisten, am Desktop und in der Mobil-Emulation. Die README-Bilder bleiben bei
 * `shots.ts`. Vertrag: `docs/images/README.md` § Store listing. Gemeinsame Schritte (dunkel, Fenstermaß, Herkunft, Bild samt JSON, Sequenz):
 * `tools/obsidian-cdp/` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup --port <port>
 * # Zweitinstanz mit eigenem Profil und Port, Lock holen, Arbeitsbaum committet (Dach: tools/obsidian-cdp/messlauf.sh mit RUNNER=listing)
 * npm run listing -- --port <port>                        # alle Motive
 * npm run listing -- --port <port> [--only regel,zuordnen]
 * ```
 *
 * Die Daten sind erfunden (`docs/images/fixture/listing/`). Das Journal entsteht nicht im Treiber, sondern durch den Befehl „Rebuild journal“ des
 * Plugins aus der CSV. Der Wegwerf-Vault steht am Ende wieder auf dem Stand von `shots.ts --setup`.
 *
 * Ohne `--only` läuft alles, das Riskanteste zuerst: die Regel-Motive (Sequenz, Dialog, Vorher/Nachher), dann die Lese-Motive am Desktop, zuletzt
 * mobil (die Emulation wird erst beim Aufräumen zurückgenommen).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, env, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, clickReal, closeExtraLeaves, installiereAbbruch, mitAufraeumen, pollUntil, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import { setWindowSize, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { buildVault, requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";

const REPO_NAME = "finance-ledger";
const PLUGIN_ID = "finance-ledger";
const OUT_DIR = "out/listing";
const FIXTURE = "docs/images/fixture/listing/notes";
const ORDNER = "Finance";
const JOURNAL = `${ORDNER}/Ledger/journal.ledger`;
const SNAPSHOTS = `.obsidian/plugins/${PLUGIN_ID}/snapshots`;
/** iPhone Pro Max, wie bei den Schwester-Plugins. */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
/** Sequenz: Fenstermaß in CSS-Pixeln. Höchstens 438 × 409, sonst fällt 12-px-Schrift im Clip unter 26 px (clipwerk, Referenz Plugin-Stücke). */
const SEQUENZ = { name: "zuordnen", breite: 420, hoehe: 408, dichte: 3 };
/** Sammelkonten, die der Import auch unter englischen Wurzeln mit deutschem Namen in `accounts.ledger` schreibt: sie dürfen in keinem Bild stehen. */
const VERBOTEN = /Bargeld|Selbst-Bewegung|Umbuchung|Eroeffnungsbilanz|Habenzinsen|Bankgebuehren/;
/** Hinweis am Kontofeld des Regel-Dialogs seit 0.18.5. Davor nannte er eine feste Kontenzahl, die auf jedem Vault falsch war. */
const KONTO_HINWEIS = "Type-ahead from the declared accounts";
const FESTE_ZAHL = /\d+\+? declared/;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const q = (wert: unknown): string => JSON.stringify(wert);
const PLUGIN = `app.plugins.plugins[${q(PLUGIN_ID)}]`;
const BLATT = "app.workspace.activeLeaf.view.contentEl";
const ZELLE = ".workspace-leaf.mod-active .fl-table td";
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** Der Treiber erkennt den Zustand nicht (anderes DOM, andere Version): der Lauf bricht ab. */
class ZustandUnbekannt extends Error {}

/** Eine Logzeile je Schritt, mit Uhrzeit; der letzte steht in der Fehlermeldung des Motivs. */
let letzterSchritt = "";
function spur(text: string): void {
  letzterSchritt = text;
  console.log(`    · ${new Date().toISOString().slice(11, 23)} ${text}`);
}

/** Seit dem letzten Aufbau hat das Fenster neu geladen oder ist abgestürzt. */
let neugeladen = false;

/**
 * Sagt im Log, wenn das Fenster während eines Schritts wegnavigiert, neu lädt oder abstürzt, samt Fehlern aus der Konsole.
 * `frameRequestedNavigation` nennt den Anlass (`reload`, `anchorClick`, `scriptInitiated` …), soweit Chromium ihn meldet.
 */
async function beobachten(cdp: Cdp): Promise<void> {
  cdp.on("Page.frameRequestedNavigation", (p) => {
    const e = p as { reason?: string; url?: string };
    spur(`EREIGNIS Navigation angefordert: ${e.reason} → ${e.url}`);
  });
  cdp.on("Page.frameNavigated", (p) => {
    const f = (p as { frame?: { parentId?: string; url?: string } }).frame;
    if (f?.parentId) return;
    neugeladen = true;
    spur(`EREIGNIS Fenster neu geladen: ${f?.url}`);
  });
  cdp.on("Inspector.targetCrashed", () => {
    neugeladen = true;
    spur("EREIGNIS Renderer abgestürzt");
  });
  await cdp.send("Page.enable");
  await cdp.send("Inspector.enable");
  await cdp.mitschnitt((zeile) => console.log(`    ! ${new Date().toISOString().slice(11, 23)} ${zeile}`));
}

async function diagnose(cdp: Cdp): Promise<string> {
  const ordner = env["LISTING_DIAGNOSE"] ?? join(cwd(), OUT_DIR);
  mkdirSync(ordner, { recursive: true });
  const pfad = join(ordner, "zustand-unbekannt.html");
  writeFileSync(pfad, await cdp.evaluate<string>("return document.body.outerHTML;").catch((e: unknown) => String(e)));
  return pfad;
}

async function warte<T>(cdp: Cdp, ausdruck: string, was: string, ms = 20_000): Promise<T> {
  const wert = await pollUntil<T>(cdp, `const w = await (async () => (${ausdruck}))(); return w ? w : null;`, ms, 150);
  if (wert === null) throw new ZustandUnbekannt(`${was} (HTML: ${await diagnose(cdp)})`);
  return wert;
}

// ---------------------------------------------------------------------------
// Vault und Plugin
// ---------------------------------------------------------------------------

/**
 * Die Hub-Ansicht abbauen, ihr Blatt aber behalten. Kein `detach`: `activeLeaf` zeigt danach noch auf das geschlossene Blatt (bis zum verzögerten
 * Layout-Lauf), `getLeaf(false)` gibt es zurück, und die nächste Ansicht entsteht unsichtbar (Obsidian 1.16.2, `getUnpinnedLeaf`).
 */
const HUB_LEEREN = `for (const l of app.workspace.getLeavesOfType("finance-hub")) await l.setViewState({ type: "empty" });`;

async function dialogeZu(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    for (let i = 0; i < 4; i++) {
      const offen = [...document.querySelectorAll(".modal-container .modal-close-button, .modal-container .modal-header-button")];
      if (offen.length === 0) break;
      offen.at(-1).click();
      await new Promise((r) => setTimeout(r, 300));
    }
    for (const m of document.querySelectorAll(".modal-container, .notice")) m.remove();
    return true;
  `);
}

/** Der Befehl „Rebuild journal“ samt Rückfrage; wartet, bis das Plugin den Lauf vermerkt hat. */
async function neuAufbauen(cdp: Cdp): Promise<void> {
  spur("Journal neu bauen");
  const vorher = await cdp.evaluate<string>(`return (await ${PLUGIN}.loadData())?.lastReimportTimestamp ?? "";`);
  await cdp.evaluate(`app.commands.executeCommandById(${q(`${PLUGIN_ID}:finance-rebuild-journal`)}); return true;`);
  await warte(cdp, `(() => { const b = [...document.querySelectorAll(".modal-container button")].find((e) => e.textContent.trim() === "Rebuild"); b?.click(); return !!b; })()`, "die Rückfrage zum Neuaufbau erschien nicht");
  await warte(cdp, `((await ${PLUGIN}.loadData())?.lastReimportTimestamp ?? "") !== ${q(vorher)}`, "der Neuaufbau lief nicht durch");
  spur("Journal gebaut, Dialoge schließen");
  await dialogeZu(cdp);
}

/** Vault auf die Listing-Daten stellen, Finanzordner setzen, Journal durch das Plugin bauen lassen. */
async function frisch(cdp: Cdp, vault: string): Promise<void> {
  spur("Vault neu aufbauen");
  await dialogeZu(cdp);
  await cdp.evaluate(`${HUB_LEEREN} await app.plugins.disablePlugin(${q(PLUGIN_ID)}); return true;`);
  for (const eintrag of readdirSync(vault)) if (eintrag !== ".obsidian") rmSync(join(vault, eintrag), { recursive: true, force: true });
  // Stände früherer Läufe stünden im Reiter „Rules“ unter „Earlier states“.
  rmSync(join(vault, SNAPSHOTS), { recursive: true, force: true });
  await warte(cdp, `app.vault.getFiles().every((f) => !f.path.startsWith(${q(`${ORDNER}/`)}))`, "Obsidian sieht die alten Dateien noch");
  cpSync(join(cwd(), FIXTURE), vault, { recursive: true });
  const regeln = readdirSync(join(cwd(), FIXTURE, ORDNER, "55-Categorizer-Rules")).map((f) => `${ORDNER}/55-Categorizer-Rules/${f}`);
  await warte(cdp, `${q(regeln)}.every((p) => { const f = app.vault.getAbstractFileByPath(p); return f && app.metadataCache.getFileCache(f)?.frontmatter?.pattern; })`, "Obsidian kennt die Regel-Notizen nicht");
  await cdp.evaluate(`
    app.saveLocalStorage("finance:filterState", null);
    await app.plugins.enablePlugin(${q(PLUGIN_ID)});
    const p = ${PLUGIN};
    await p.saveData({ ...((await p.loadData()) ?? {}), financeRoot: ${q(ORDNER)} });
    await app.plugins.disablePlugin(${q(PLUGIN_ID)});
    await app.plugins.enablePlugin(${q(PLUGIN_ID)});
    return true;
  `);
  await warte(cdp, `${PLUGIN}?.pluginData?.financeRoot === ${q(ORDNER)}`, "der Finanzordner steht nicht");
  await neuAufbauen(cdp);
  const journal = readFileSync(join(vault, JOURNAL), "utf-8");
  const buchungen = journal.match(/^2026-10-\d\d \*/gm)?.length ?? 0;
  if (buchungen !== 13) throw new ZustandUnbekannt(`das Journal hat ${buchungen} Buchungen statt 13`);
}

// ---------------------------------------------------------------------------
// Ansicht
// ---------------------------------------------------------------------------

/** Der Finance-Hub als einziges Blatt im Hauptbereich, auf dem gewünschten Reiter. `konto` filtert den Ledger. */
async function hub(cdp: Cdp, tab: "ledger" | "category" | "saldo" | "tbc" | "rules", konto = ""): Promise<void> {
  spur(`Ansicht öffnen: Reiter ${tab}`);
  await dialogeZu(cdp);
  await cdp.evaluate(`
    app.saveLocalStorage("finance:filterState", JSON.stringify({ dateFrom: "", dateTo: "", counterparty: "", account: ${q(konto)}, tags: "" }));
    ${HUB_LEEREN}
    // Die Ansicht entsteht neu, damit jeder Reiter Filter, Journal und Regeln frisch liest.
    const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
    await leaf.setViewState({ type: "empty" });
    await leaf.setViewState({ type: "finance-hub", active: true });
    app.workspace.setActiveLeaf(leaf, { focus: true });
    leaf.view.showTab(${q(tab)});
    return true;
  `);
  await warte(cdp, `app.workspace.activeLeaf?.view?.getViewType() === "finance-hub" && ${BLATT}.innerText.length > 40`, `der Reiter ${tab} erschien nicht`);
  await closeExtraLeaves(cdp);
  await sleep(600);
}

/** Echter Klick auf die Mitte des Elements, das `finde` liefert. */
async function klickAuf(cdp: Cdp, finde: string, was: string): Promise<{ x: number; y: number }> {
  const p = await warte<{ x: number; y: number }>(cdp, `(() => { const e = ${finde}; if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 1 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, `${was} fehlt`);
  // Nennt das Element, das unter dem Zeiger liegt, wenn es nicht das Ziel ist.
  const fremd = await cdp.evaluate<string>(`const z = ${finde}; const o = document.elementFromPoint(${p.x}, ${p.y}); return !z || !o || z === o || z.contains(o) ? "" : o.tagName + "." + o.getAttribute("class");`);
  spur(`Klick: ${was} bei ${Math.round(p.x)},${Math.round(p.y)}${fremd ? ` (dort liegt ${fremd})` : ""}`);
  const m = { x: p.x, y: p.y, button: "left", clickCount: 1 };
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseMoved", button: "none" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
  return p;
}

const zeigerWeg = (cdp: Cdp): Promise<unknown> => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });

/** Jeder Text steht in `wurzel` sichtbar und ganz im Ausschnitt. */
async function sichtbar(cdp: Cdp, box: Rect, texte: string[], wurzel = BLATT): Promise<void> {
  const fehlt = await cdp.evaluate<string[]>(`
    const wurzel = ${wurzel};
    const knoten = [];
    const lauf = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
    while (lauf.nextNode()) knoten.push(lauf.currentNode);
    return ${q(texte)}.filter((text) => !knoten.some((k) => {
      if (!k.textContent.includes(text) || !k.parentElement.checkVisibility()) return false;
      const bereich = document.createRange();
      bereich.selectNodeContents(k);
      const r = bereich.getBoundingClientRect();
      return r.width > 0 && r.height > 1 && r.left >= ${box.x - 1} && r.right <= ${box.x + box.width + 1} && r.top >= ${box.y - 1} && r.bottom <= ${box.y + box.height + 1};
    }));
  `);
  if (fehlt.length > 0) throw new Error(`nicht sichtbar im Ausschnitt: ${fehlt.join(" | ")}`);
}

/** Der Text steht irgendwo in der Ansicht (auch außerhalb des Ausschnitts): belegt den Zustand, nicht das Bild. */
async function zeigt(cdp: Cdp, texte: string[]): Promise<void> {
  await warte(cdp, `${q(texte)}.every((t) => ${BLATT}.innerText.includes(t))`, `die Ansicht zeigt nicht ${texte.join(", ")}`);
}

async function ohneVerbotenes(cdp: Cdp): Promise<void> {
  const text = await cdp.evaluate<string>(`return document.body.innerText + "\\n" + [...document.querySelectorAll("input")].map((e) => e.value).join("\\n");`);
  const treffer = VERBOTEN.exec(text);
  if (treffer) throw new Error(`im Fenster steht ein festes Konto des Imports: ${treffer[0]}`);
}

async function fenster(cdp: Cdp, breite: number, hoehe: number): Promise<Rect> {
  await cdp.evaluate(`window.require("electron").remote.getCurrentWindow().setMinimumSize(200, 200); return true;`);
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await setWindowSize(cdp, breite, hoehe);
  const messen = (): Promise<{ w: number; h: number }> => cdp.evaluate("return { w: window.innerWidth, h: window.innerHeight };");
  let ist = await messen();
  if (ist.h < hoehe - 2) {
    // macOS macht kein Fenster höher als der freie Bildschirm; die Fläche gibt dann die Emulation vor, ohne Mobil-Modus und mit der Dichte des Bildschirms.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: breite, height: hoehe, deviceScaleFactor: 0, mobile: false });
    await sleep(500);
    ist = await messen();
    console.log(`      · Fenster ${breite} × ${hoehe} emuliert, der Bildschirm ist niedriger`);
  }
  if (Math.abs(ist.w - breite) > 2 || Math.abs(ist.h - hoehe) > 2) throw new Error(`Fenster ${ist.w} × ${ist.h} statt ${breite} × ${hoehe}`);
  return { x: 0, y: 0, width: ist.w, height: ist.h };
}

/** Kategorienbaum mit aufgeklappten Ausgaben; der Auffangkorb bleibt zu, sein Unterkonto trägt nur den Dateinamen der CSV. */
async function kategorienBaum(cdp: Cdp): Promise<void> {
  await hub(cdp, "category");
  for (const konto of ["Expenses", "Expenses:Home", "Expenses:Food"]) {
    const caret = `[...${BLATT}.querySelectorAll(".fl-caret")].find((e) => e.getAttribute("aria-label") === ${q(konto)} && e.checkVisibility())`;
    await klickAuf(cdp, caret, `Aufklapp-Pfeil ${konto}`);
    await warte(cdp, `${caret}?.getAttribute("aria-expanded") === "true"`, `${konto} klappt nicht auf`);
  }
  await sleep(300);
}

// ---------------------------------------------------------------------------
// Motive: nur lesen
// ---------------------------------------------------------------------------

interface Lesen {
  name: string;
  hauptstelle: string;
  /** Blatt am Desktop, CSS-Pixel. */
  blatt: [number, number];
  zustand: (cdp: Cdp) => Promise<void>;
  /** Belegt den Zustand, auch außerhalb des Ausschnitts. */
  werte: string[];
  /** Muss im Bild stehen. */
  desktop: string[];
  mobil: string[];
}

/** Breite Tabellen zuerst. Summen: Ausgaben 1.248,35 (Home 912,00, Food 216,45, offen 119,90), Saldo 2.351,65. */
const LESEN: Lesen[] = [
  {
    name: "kategorien", hauptstelle: ZELLE, blatt: [440, 520], zustand: kategorienBaum,
    werte: ["1,248.35", "912.00", "216.45", "119.90"],
    desktop: ["Home", "Rent", "Power", "Food", "Bakery", "Groceries", "Uncategorized", "912.00", "216.45", "119.90"],
    mobil: ["Home", "Rent", "Food"],
  },
  {
    name: "ledger-ausgaben", hauptstelle: ZELLE, blatt: [760, 640], zustand: (c) => hub(c, "ledger", "Expenses"),
    werte: ["12 postings", "1,248.35"], desktop: ["Landlord", "Flower Stall", "12 postings", "1,248.35"], mobil: ["2026-10-"],
  },
  {
    name: "ledger-food", hauptstelle: ZELLE, blatt: [760, 520], zustand: (c) => hub(c, "ledger", "Food"),
    werte: ["7 postings", "216.45"], desktop: ["Market Hall", "Corner Bakery", "7 postings", "216.45"], mobil: ["2026-10-"],
  },
  {
    name: "salden", hauptstelle: ZELLE, blatt: [640, 340], zustand: (c) => hub(c, "saldo"),
    werte: ["Assets:Checking", "2,351.65", "2026-09-30"], desktop: ["Assets:Checking", "2,351.65", "2026-09-30"], mobil: ["Assets:Checking"],
  },
  {
    name: "offen", hauptstelle: ZELLE, blatt: [440, 420], zustand: (c) => hub(c, "tbc"),
    werte: ["89.00", "18.90", "12.00", "119.90"],
    desktop: ["Bike Shop", "Book Nook", "Flower Stall", "89.00", "119.90"], mobil: ["Bike Shop", "Book Nook", "Flower Stall"],
  },
  {
    name: "regeln", hauptstelle: ".workspace-leaf.mod-active .setting-item-name", blatt: [440, 640], zustand: (c) => hub(c, "rules"),
    werte: ["employer", "landlord", "market hall", "corner bakery", "power company"],
    desktop: ["employer", "landlord", "market hall", "corner bakery", "power company"], mobil: ["market hall"],
  },
];

async function lesen(cdp: Cdp, v: Lesen, mobil: boolean): Promise<Rect> {
  if (!mobil) await fenster(cdp, v.blatt[0] + 80, v.blatt[1] + 120);
  await v.zustand(cdp);
  const box = mobil ? TELEFON : await bereichSetzen(cdp, ...v.blatt);
  await zeigerWeg(cdp);
  await sleep(600);
  await zeigt(cdp, v.werte);
  await sichtbar(cdp, box, mobil ? v.mobil : v.desktop);
  return box;
}

// ---------------------------------------------------------------------------
// Motive: eine Regel anlegen
// ---------------------------------------------------------------------------

const REGEL = "Expenses:Bike";
const CLASSIFY = `[...${BLATT}.querySelectorAll("tr")].find((tr) => tr.textContent.includes("Bike Shop") && tr.querySelector("button")?.checkVisibility())?.querySelector("button")`;
const DIALOG = `document.querySelector(".modal-container .modal")`;
const KONTOFELD = `document.querySelector(".modal-container input[list]")`;
const SPEICHERN = `[...document.querySelectorAll(".modal-container button")].find((e) => e.textContent.trim() === "Save rule")`;

async function dialogOeffnen(cdp: Cdp): Promise<void> {
  await klickAuf(cdp, CLASSIFY, "Knopf „Classify“ bei Bike Shop");
  await warte(cdp, KONTOFELD, "der Regel-Dialog öffnet sich nicht");
  await sleep(400);
}

async function dialogPruefen(cdp: Cdp): Promise<void> {
  const text = await cdp.evaluate<string>(`return ${DIALOG}?.textContent ?? "";`);
  const treffer = FESTE_ZAHL.exec(text);
  if (treffer) throw new Error(`der Regel-Dialog nennt „${treffer[0]} accounts“ (feste Kontenzahl, alter Build im Vault?)`);
  if (!text.includes(KONTO_HINWEIS)) throw new Error(`dem Regel-Dialog fehlt der Hinweis „${KONTO_HINWEIS}“`);
}

/** Muster und Konto stehen so in den Feldern, wie das Bild und die Regel sie brauchen. */
async function felderPruefen(cdp: Cdp): Promise<void> {
  const werte = await cdp.evaluate<string[]>(`return [...${DIALOG}.querySelectorAll("input")].map((e) => e.value);`);
  for (const wert of ["bike shop", REGEL]) if (!werte.includes(wert)) throw new Error(`im Regel-Dialog fehlt der Feldwert „${wert}“ (steht: ${werte.filter(Boolean).join(" | ")})`);
}

/** Kontofeld füllen wie der GUI-Smoke (`scripts/gui-smoke.ts`): Wert setzen und `input` melden, ohne Fokus und damit ohne native Vorschlagsliste. */
async function kontoSetzen(cdp: Cdp): Promise<void> {
  spur("Kontofeld füllen");
  await cdp.evaluate(`const i = ${KONTOFELD}; i.value = ${q(REGEL)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
}

async function regelDialog(cdp: Cdp): Promise<Rect> {
  const box = await fenster(cdp, 460, 860);
  await hub(cdp, "tbc");
  await dialogOeffnen(cdp);
  await dialogPruefen(cdp);
  await kontoSetzen(cdp);
  await cdp.evaluate(`document.activeElement?.blur?.(); return true;`);
  await sleep(500);
  await zeigerWeg(cdp);
  await felderPruefen(cdp);
  await sichtbar(cdp, box, ["New categorization rule", "Matches: 1 TBC transaction", "Save rule"], DIALOG);
  return box;
}

/** Regel für „Bike Shop“ über den Dialog speichern und das Journal neu bauen; der Dialog selbst kommt in kein Bild. */
async function regelAnlegen(cdp: Cdp): Promise<void> {
  await hub(cdp, "tbc");
  await dialogOeffnen(cdp);
  await kontoSetzen(cdp);
  spur("Klick: „Save rule“");
  if (!(await clickReal(cdp, SPEICHERN))) throw new ZustandUnbekannt(`Knopf „Save rule“ fehlt (HTML: ${await diagnose(cdp)})`);
  spur("auf Dialog-Ende und Regel-Notiz warten");
  await warte(cdp, `!document.querySelector(".modal-container")`, "die Regel wurde nicht gespeichert");
  await warte(cdp, `app.vault.getMarkdownFiles().some((f) => app.metadataCache.getFileCache(f)?.frontmatter?.ledger_account === ${q(REGEL)})`, "die neue Regel-Notiz fehlt");
  await neuAufbauen(cdp);
}

async function vorherNachher(cdp: Cdp, stand: "vorher" | "nachher"): Promise<Rect> {
  await fenster(cdp, 520, 700);
  if (stand === "nachher") await regelAnlegen(cdp);
  await kategorienBaum(cdp);
  spur("Blatt auf 440 × 520 stellen");
  const box = await bereichSetzen(cdp, 440, 520);
  await zeigerWeg(cdp);
  await sleep(600);
  spur("Bildinhalt prüfen");
  await sichtbar(cdp, box, stand === "vorher" ? ["Uncategorized", "119.90"] : ["Bike", "89.00", "Uncategorized", "30.90"]);
  if (stand === "vorher" && (await cdp.evaluate<boolean>(`return ${BLATT}.innerText.includes("Bike");`))) throw new Error("vorher: das Konto Bike steht schon im Baum");
  return box;
}

/** „Classify“ → Konto tippen → zum Knopf rollen → „Save rule“ → die Zeile ist weg, zwei Zahlungen bleiben. */
async function sequenz(cdp: Cdp, vault: string, herkunft: Herkunft): Promise<string> {
  const box = await fenster(cdp, SEQUENZ.breite, SEQUENZ.hoehe);
  await hub(cdp, "tbc");
  // Vorprobe ohne Aufnahme: nennt der Dialog die feste Zahl, entsteht gar nichts.
  await dialogOeffnen(cdp);
  await dialogPruefen(cdp);
  await dialogeZu(cdp);
  await zeigerWeg(cdp);
  await sleep(500);
  await sichtbar(cdp, box, ["Bike Shop", "Book Nook", "Flower Stall", "119.90"]);

  const klicks: { key: string; x: number; y: number }[] = [];
  const klick = (key: string, finde: string, danach: () => Promise<void>) => async (): Promise<void> => {
    const p = await klickAuf(cdp, finde, key);
    const x = (p.x - box.x) / box.width;
    const y = (p.y - box.y) / box.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) throw new Error(`${key}: Klickziel liegt außerhalb des Ausschnitts`);
    klicks.push({ key, x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    await danach();
  };
  const rollen = async (): Promise<void> => {
    const weg = await cdp.evaluate<{ x: number; y: number; dy: number }>(`
      const m = ${DIALOG}.getBoundingClientRect();
      const k = ${SPEICHERN}.getBoundingClientRect();
      return { x: m.x + m.width / 2, y: m.y + m.height / 2, dy: Math.max(0, Math.round(k.bottom + 16 - Math.min(m.bottom, window.innerHeight))) };
    `);
    await felderPruefen(cdp);
    if (weg.dy > 0) await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: weg.x, y: weg.y, deltaX: 0, deltaY: weg.dy });
    await sleep(700);
    await sichtbar(cdp, box, ["Save rule"], DIALOG);
  };
  const schritte: Schritt[] = [
    {
      key: "Classify", kind: "key", target: "bike-shop", halt: 0.8,
      aktion: klick("Classify", CLASSIFY, async () => {
        await warte(cdp, KONTOFELD, "der Regel-Dialog öffnet sich nicht");
        await cdp.evaluate(`const f = ${KONTOFELD}; f.scrollIntoView({ block: "center" }); f.focus(); return true;`);
        await sleep(400);
      }),
    },
    { key: REGEL, kind: "text", target: "account", halt: 0.6 },
    { key: "Scroll", kind: "key", target: "save", halt: 0.4, aktion: rollen },
    {
      key: "Save", kind: "key", target: "save", halt: 0.8,
      aktion: klick("Save", SPEICHERN, async () => {
        await warte(cdp, `!document.querySelector(".modal-container") && !${CLASSIFY}`, "die Zeile „Bike Shop“ verschwindet nicht");
        await zeigerWeg(cdp);
        await sleep(500);
      }),
    },
  ];
  const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", inhalt: "erfundene Daten aus docs/images/fixture/listing", klicks };
  const scale = SEQUENZ.dichte / (await cdp.evaluate<number>("return window.devicePixelRatio;"));
  const ziel = join(OUT_DIR, SEQUENZ.name);
  const ergebnis = await aufnehmen(cdp, SEQUENZ.name, schritte, { outDir: ziel, modus: "schritt", clip: box, scale, anschlag: 0.08, vorhalt: 0.8, herkunft: herk });
  await sichtbar(cdp, box, ["Book Nook", "Flower Stall", "30.90"]);
  await zeigt(cdp, ["1 new rule"]);
  if (await cdp.evaluate<boolean>(`return !!(${CLASSIFY});`)) throw new Error("die Zeile „Bike Shop“ steht noch in der Liste");
  await ohneVerbotenes(cdp);
  const regeln = join(vault, ORDNER, "55-Categorizer-Rules");
  if (!readdirSync(regeln).some((f) => readFileSync(join(regeln, f), "utf-8").includes(REGEL))) throw new Error("die Regel steht nicht in einer Notiz");
  const schrift = await sequenzSchrift(cdp, ZELLE, ergebnis.pixel_je_css);
  return ergebnisSchreiben(ziel, { ...ergebnis, ...schrift });
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

const GRUPPE_LESEN = [...LESEN.map((v) => v.name), ...LESEN.map((v) => `${v.name}-mobil`)];
const GRUPPE_REGEL = [SEQUENZ.name, "regel", "vorher", "nachher"];

async function main(): Promise<void> {
  if (argv.includes("--list")) {
    console.log(`regel: ${GRUPPE_REGEL.join(",")}\nlesen: ${GRUPPE_LESEN.join(",")}`);
    return;
  }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  // Reihenfolge des Laufs, auch mit `--only`: mobil zuletzt.
  const alle = [...GRUPPE_REGEL, ...GRUPPE_LESEN];
  const unbekannt = (nur ?? []).filter((n) => !alle.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${alle.join(", ")}`);
  const dran = nur ? alle.filter((n) => nur.includes(n)) : alle;
  const vault = stagingVaultDir(REPO_NAME);
  if (!existsSync(join(vault, ".obsidian"))) throw new Error(`${vault} fehlt: erst npm run shots -- --setup`);
  requireEigenerBuild(join(vault, ".obsidian", "plugins", PLUGIN_ID, "main.js"), join(cwd(), "main.js"));

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    await beobachten(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };

  installiereAbbruch();
  let cdp = await haenge();
  let mobil = false;
  let fehler = 0;
  const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
  const bereit = async (): Promise<void> => {
    await cdp.evaluate(`app.vault.setConfig("showRibbon", false); return true;`);
    await dunkelBereit(cdp, { zoom: 1 });
  };

  /** Wartet nach einem Neuladen, bis `app` wieder steht; ist die Verbindung weg, wird neu angehängt. */
  const appDa = async (): Promise<void> => {
    const ende = Date.now() + 45_000;
    let grund = "";
    while (Date.now() < ende) {
      try {
        if (await cdp.evaluate<boolean>("return !!window.app?.workspace?.layoutReady && !!window.app.plugins;", { timeoutMs: 3000 })) return;
        grund = "app fehlt";
      } catch (e) {
        grund = (e as Error).message;
        if (/Verbindung geschlossen/.test(grund)) cdp = await haenge().catch(() => cdp);
      }
      await sleep(500);
    }
    throw new Error(`Obsidian kommt nach dem Neuladen nicht zurück: ${grund}`);
  };

  await mitAufraeumen(async () => {
    await bereit();
    let unberuehrt = false;
    for (const name of dran) {
      try {
        console.log(`  … ${name}`);
        if (neugeladen) {
          await appDa();
          await bereit();
          neugeladen = false;
          unberuehrt = false;
        }
        const istMobil = name.endsWith("-mobil");
        const v = LESEN.find((x) => x.name === name.replace(/-mobil$/, ""));
        if (istMobil && !mobil) {
          mobil = true;
          cdp = await mobilEin(cdp, haenge, { dichte: 4, breite: TELEFON.width, hoehe: TELEFON.height });
          await bereit();
        }
        // Die Lese-Motive teilen sich einen Aufbau; jedes Regel-Motiv beginnt von vorn.
        if (!v || !unberuehrt) await frisch(cdp, vault);
        unberuehrt = !!v;
        if (name === SEQUENZ.name) {
          console.log(`  ✓ ${await sequenz(cdp, vault, herkunft)}`);
          continue;
        }
        const motiv: Motiv<Cdp> = {
          name, mobil: istMobil, hauptstelle: v ? v.hauptstelle : name === "regel" ? ".modal-container .setting-item-name" : ZELLE,
          async run(c) {
            const box = v ? await lesen(c, v, istMobil) : name === "regel" ? await regelDialog(c) : await vorherNachher(c, name as "vorher" | "nachher");
            await ohneVerbotenes(c);
            spur("Bild aufnehmen");
            return box;
          },
        };
        console.log(`  ✓ ${await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: istMobil ? 4 : 3, herkunft })}`);
      } catch (e) {
        fehler++;
        unberuehrt = false;
        console.log(`  ✗ ${name}: ${(e as Error).message}\n    letzter Schritt: ${letzterSchritt}`);
        if (e instanceof ZustandUnbekannt) throw e;
      }
    }
  }, async () => {
    try {
      spur("Aufräumen: auf app warten");
      await appDa();
      if (mobil) { await mobilAus(cdp); cdp = await haenge(); await appDa(); }
      await dialogeZu(cdp);
      await cdp.evaluate(`${HUB_LEEREN} app.saveLocalStorage("finance:filterState", null); await app.plugins.disablePlugin(${q(PLUGIN_ID)}); return true;`);
      buildVault({ repoRoot: cwd(), vaultDir: vault, fixtureDir: join(cwd(), "docs/images/fixture"), generator: "make-ledger.mjs", pluginId: PLUGIN_ID });
    } catch (e) {
      fehler++;
      console.log(`  ✗ Vault steht nicht wieder wie vorher: ${(e as Error).message}`);
    }
    cdp.close();
  }, "Vault zurückstellen");
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
