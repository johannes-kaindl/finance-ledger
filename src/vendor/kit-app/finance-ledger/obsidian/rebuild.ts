// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/rebuild.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Aufbauen und Stand nachziehen: der eine Weg für den Befehl, die beiden Re-Import-Knöpfe und den CSV-Import.
import type { App } from 'obsidian';
import type { LogPort, VaultPort } from '../core/ports';
import { runNativeImport, type NativeImportResult } from './nativeImport';
import type { ResolvedFinancePaths } from './state/financePaths';
import type { PluginData } from './types/plugin-data';

export interface RebuildOptions {
  app: App;
  paths: ResolvedFinancePaths;
  accessor: { loadData: () => Promise<PluginData>; saveData: (data: PluginData) => Promise<void> };
  log?: LogPort;
  /** Wie `NativeImportOptions.vault`. */
  vault?: VaultPort;
}

/** Baut Journal und Notizen neu auf. Gab es etwas aufzubauen, hält er den Zeitpunkt fest und setzt den Zähler der neuen Regeln zurück; die Daten liest er dafür erst nach dem Lauf. */
export async function rebuildAndRecord({ app, paths, accessor, log, vault }: RebuildOptions): Promise<NativeImportResult> {
  const result = await runNativeImport({ app, paths, ...(log ? { log } : {}), ...(vault ? { vault } : {}) });
  if (result.files.length > 0) {
    const data = await accessor.loadData();
    await accessor.saveData({ ...data, lastReimportTimestamp: new Date().toISOString(), rulesAddedSinceReimport: 0 });
  }
  return result;
}
