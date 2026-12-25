// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Finance Ledger als App im Kit (Welle 42): hledger-Journal als filterbare Tabelle, Saldo- und Kategorie-Übersichten, TBC-Triage mit Kategorisierungsregeln als Vault-Notizen, Dashboard und eingebauter CSV-Import, der Journal, Kontenplan und Notizen schreibt (mobil-fähig, ohne Node).
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountFinanceLedger`), `styles.css` (erzeugt aus `FINANCE_LEDGER_CSS` aus `./styles` und den Kit-Konstanten `HUB_CSS`, `PROMPT_TEXT_CSS`, `SETTING_BODY_HOST_CSS`, `SHOW_TEXT_CSS`) und Doku. Braucht `decimal.js` im Plugin. Kein Export über das Haupt-Barrel; vendort wird `src/apps/finance-ledger/` nach `src/vendor/kit-app/finance-ledger/`. */
import type { Plugin } from "obsidian";
import { exposeSeam } from "../../kit-obsidian/expose-seam";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { FinanceLedgerApp } from "./obsidian/app";
import type { PluginData } from "./obsidian/types/plugin-data";
import { FINANCE_LEDGER_STRINGS_DE, FINANCE_LEDGER_STRINGS_EN } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { FINANCE_LEDGER_STRINGS_EN, FINANCE_LEDGER_STRINGS_DE } from "./strings";
export { FinanceLedgerApp } from "./obsidian/app";
export { VIEW_TYPE_HUB } from "./obsidian/views/hub/FinanceHubView";
export type { PluginData } from "./obsidian/types/plugin-data";

/** Was `mountFinanceLedger` am Plugin-Objekt bereitstellt: die Naht für GUI-Smoke und Aufnahme-Treiber. */
export interface FinanceLedgerSeam {
  readonly pluginData: PluginData;
}

/** Registriert Texte, Einstellungen, Ansicht, Befehle, Ribbon, Protokoll-Handler und Einstellungs-Tab. Aufrufort: `onload`. */
export async function mountFinanceLedger(plugin: Plugin): Promise<FinanceLedgerApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: { en: FINANCE_LEDGER_STRINGS_EN, de: FINANCE_LEDGER_STRINGS_DE } });
  const app = new FinanceLedgerApp(plugin);
  exposeSeam(plugin, app, ["pluginData"]);
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.pluginData, (data) => { app.reloadSettings(data); });
  await external.start(() => app.load());
  return app;
}
