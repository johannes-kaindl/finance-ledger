// vendored from obsidian-kit@0.164.0, src/apps/finance-ledger/obsidian/categorizer-rules/state.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Kleine Ableitungen der Regel-Verwaltung, die Tab, Befehle und Einstellungen teilen.
import { normalizePath } from 'obsidian';
import type { PluginData } from '../types/plugin-data';
import type { ResolvedFinancePaths } from '../state/financePaths';
import { normalizeVaultDir } from '../../../../kit/vault-path';

/** Name des Archivordners, wenn in den Einstellungen keiner steht. */
export const DEFAULT_ARCHIVE_NAME = '_Archive';

/** Der Archivordner der Regeln. Der Regel-Ordner selbst ist keiner (archivieren wäre dann ein Nichtstun). */
export function resolveArchiveFolder(setting: string, paths: ResolvedFinancePaths): string {
  const own = normalizeVaultDir(setting.trim());
  const fallback = `${paths.rulesFolder}/${DEFAULT_ARCHIVE_NAME}`;
  if (own === '') return fallback;
  const folder = normalizePath(own);
  return folder === paths.rulesFolder ? fallback : folder;
}

/** Ob die Regeln nach dem letzten Neuaufbau geändert wurden (dann zeigt das Journal noch den alten Stand). */
export function rulesChangedSinceRebuild(data: Pick<PluginData, 'rulesChangedAt' | 'lastReimportTimestamp'>): boolean {
  if (!data.rulesChangedAt) return false;
  return !data.lastReimportTimestamp || data.rulesChangedAt > data.lastReimportTimestamp;
}
