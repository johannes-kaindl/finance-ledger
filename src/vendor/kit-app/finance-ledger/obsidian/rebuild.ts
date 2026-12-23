// vendored from obsidian-kit@0.164.0, src/apps/finance-ledger/obsidian/rebuild.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Aufbauen und Stand nachziehen: der eine Weg für den Befehl, die beiden Re-Import-Knöpfe und den CSV-Import.
import type { App } from 'obsidian';
import { createBusyGuard, type BusyGuard } from '../../../kit/busy-guard';
import type { LogPort, VaultPort } from '../core/ports';
import { runNativeImport, type NativeImportResult } from './nativeImport';
import type { ResolvedFinancePaths } from './state/financePaths';
import type { PluginData } from './types/plugin-data';
import { t } from '../strings';

/** Befehl, Re-Import-Knöpfe, CSV-Import und CLI schreiben dieselben Dateien: je App läuft ein Neuaufbau. */
const guards = new WeakMap<App, BusyGuard>();

/** Ein Neuaufbau läuft schon; es wurde nichts geschrieben. */
export class RebuildBusyError extends Error {
  constructor() {
    super(t('notice.rebuildBusy'));
    this.name = 'RebuildBusyError';
  }
}

export interface RebuildOptions {
  app: App;
  paths: ResolvedFinancePaths;
  accessor: { loadData: () => Promise<PluginData>; saveData: (data: PluginData) => Promise<void> };
  log?: LogPort;
  /** Wie `NativeImportOptions.vault`. */
  vault?: VaultPort;
  /** Läuft unter derselben Sperre vor dem Aufbau (der CSV-Import legt hier seine Dateien ab); nicht, wenn abgewiesen wird. */
  before?: () => Promise<void>;
}

/** Baut Journal und Notizen neu auf. Gab es etwas aufzubauen, hält er den Zeitpunkt fest und setzt den Zähler der neuen Regeln zurück; die Daten liest er dafür erst nach dem Lauf. */
export async function rebuildAndRecord({ app, paths, accessor, log, vault, before }: RebuildOptions): Promise<NativeImportResult> {
  let guard = guards.get(app);
  if (!guard) guards.set(app, (guard = createBusyGuard()));
  if (!guard.tryAcquire()) throw new RebuildBusyError();
  try {
    await before?.();
    const result = await runNativeImport({ app, paths, ...(log ? { log } : {}), ...(vault ? { vault } : {}) });
    if (result.files.length > 0) {
      const data = await accessor.loadData();
      await accessor.saveData({ ...data, lastReimportTimestamp: new Date().toISOString(), rulesAddedSinceReimport: 0 });
    }
    return result;
  } finally {
    guard.release();
  }
}
