// vendored from obsidian-kit@0.127.0, src/apps/finance-ledger/obsidian/types/plugin-data.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { DEFAULT_PATH_SETTINGS, type FinancePathSettings } from '../state/financePaths';
import type { SignMode, ColorScheme } from '../../core/views/helpers';
import type { MergeSourceMode } from '../categorizer-rules/ops';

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
};
