// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/types/plugin-data.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { DEFAULT_PATH_SETTINGS, type FinancePathSettings } from '../state/financePaths';
import type { SignMode, ColorScheme } from '../../core/views/helpers';
import type { MergeSourceMode } from '../categorizer-rules/ops';
import { normalizeFolder } from '../../../../kit/folder-hide';

export interface PluginData extends FinancePathSettings {
  lastReimportTimestamp: string | null;
  rulesAddedSinceReimport: number;
  /** Letzte Änderung an den Regeln (anlegen, bearbeiten, zusammenführen …); liegt sie nach `lastReimportTimestamp`, bietet der Tab „Regeln“ den Neuaufbau an. */
  rulesChangedAt: string | null;
  /** Was mit der Quelle beim Zusammenführen zweier Regeln geschieht. */
  mergeSourceMode: MergeSourceMode;
  /** Archivordner für Regeln; leer: `_Archive` im Regel-Ordner. */
  ruleArchiveFolder: string;
  /**
   * Pfad zum Importer-Repo — nur noch für den kopierbaren CLI-Befehl.
   *
   * Der Importlauf selbst findet im Plugin statt (`runNativeImport`); das CLI
   * braucht es nur noch für den Import-Report.
   */
  importerCwd: string;
  // F1 — Vorzeichen- & Farb-Darstellung (Default intuitiv/klassisch dreht die
  // rohe hledger-Optik auf Einnahmen +/grün, Ausgaben −/rot).
  signMode: SignMode;
  colorScheme: ColorScheme;
  /** Aufbau der Einstellungsseite (Kit `settings-overview`); ein gemeinsamer Wert des Settings Assistant geht vor. */
  settingsLayout: string;
}

export const DEFAULT_PLUGIN_DATA: PluginData = {
  ...DEFAULT_PATH_SETTINGS,
  lastReimportTimestamp: null,
  rulesAddedSinceReimport: 0,
  rulesChangedAt: null,
  mergeSourceMode: 'deprecate',
  ruleArchiveFolder: '',
  importerCwd: '',
  signMode: 'intuitive',
  colorScheme: 'classic',
  settingsLayout: 'jump',
};

/**
 * Der geladene Stand aus `data.json`, gegen die Vorgaben gemerged und mit normalisierten Vault-Ordnern: ohne Leerraum und ohne Schrägstrich am Ende
 * (`Finance/` aus einer Zeit vor der Ordnerauswahl wird `Finance`). Ein Wert, der kein Text ist, fällt auf die Vorgabe zurück. Geschrieben wird erst beim
 * nächsten Speichern; die Unterordner (relativ zu `financeRoot`) bleiben, wie sie sind, `resolveFinancePaths` fügt sie mit `normalizePath` zusammen.
 */
export function mergeLoadedPluginData(loaded: Partial<PluginData> | null | undefined): PluginData {
  const merged = { ...DEFAULT_PLUGIN_DATA, ...(loaded ?? {}) };
  const folder = (value: unknown, fallback: string): string => (typeof value === 'string' ? normalizeFolder(value) : fallback);
  return {
    ...merged,
    financeRoot: folder(merged.financeRoot, DEFAULT_PLUGIN_DATA.financeRoot),
    ruleArchiveFolder: folder(merged.ruleArchiveFolder, DEFAULT_PLUGIN_DATA.ruleArchiveFolder),
  };
}
