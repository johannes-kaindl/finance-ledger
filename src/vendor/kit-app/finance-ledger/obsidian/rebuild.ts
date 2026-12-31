// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/rebuild.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Aufbauen und Stand nachziehen: der eine Weg für den Befehl, die beiden Re-Import-Knöpfe und den CSV-Import.
import type { App } from 'obsidian';
import { createBusyGuard, type BusyGuard } from '../../../kit/busy-guard';
import { noteName } from '../../../kit/rel-path';
import type { LogPort, VaultPort } from '../core/ports';
import { runNativeImport, type NativeImportResult } from './nativeImport';
import { keepLedgerFiles, ledgerPaths, noteLedgerWritten } from './keepVersions';
import { obsidianVaultPort } from './vault-port';
import type { ResolvedFinancePaths } from './state/financePaths';
import type { PluginData } from './types/plugin-data';
import { t } from '../strings';

/** So viele Notizen nennt die Meldung beim Namen. */
const NAMED = 3;

/** Der Satz zu den Notizen, die der Lauf nicht sichern konnte, sonst `null`. Wer nach dem Lauf Erfolg meldet, zeigt ihn mit. */
export function notSavedText({ notesNotSaved: list }: Pick<NativeImportResult, 'notesNotSaved'>): string | null {
  const [first] = list;
  if (first === undefined) return null;
  const names = list.slice(0, NAMED).map((n) => noteName(n.path)).join(', ') + (list.length > NAMED ? ' …' : '');
  return t('notice.rebuildNotSaved', String(list.length), names, /[.!?]$/.test(first.reason) ? first.reason : `${first.reason}.`);
}

/** Befehl, Re-Import-Knöpfe, CSV-Import und CLI schreiben dieselben Dateien: je App läuft ein Neuaufbau. */
const guards = new WeakMap<App, BusyGuard>();

/** Ein Neuaufbau läuft schon; es wurde nichts geschrieben. */
export class RebuildBusyError extends Error {
  constructor() {
    super(t('notice.rebuildBusy'));
    this.name = 'RebuildBusyError';
  }
}

/** Die Zeile zu Kontonummern, die nicht in `konten.yaml` stehen, für die Meldung nach Neuaufbau und CSV-Import; `null`, wenn jede ein Konto hat. */
export function missingAccountsLine(result: NativeImportResult, paths: ResolvedFinancePaths): string | null {
  if (result.withoutAccount.length === 0) return null;
  return t('notice.withoutAccount', paths.kontenFile, result.withoutAccount.map((a) => `${a.number || '–'} (${a.count}${a.inactive ? ', aktiv: false' : ''})`).join(', '));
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

/** Baut Journal und Notizen neu auf; Journal und Eröffnungsbilanz werden vorher gesichert, und ohne Sicherung läuft nichts. Gab es etwas aufzubauen, hält er den Zeitpunkt fest und setzt den Zähler der neuen Regeln zurück; die Daten liest er dafür erst nach dem Lauf. */
export async function rebuildAndRecord({ app, paths, accessor, log, vault, before }: RebuildOptions): Promise<NativeImportResult> {
  let guard = guards.get(app);
  if (!guard) guards.set(app, (guard = createBusyGuard()));
  if (!guard.tryAcquire()) throw new RebuildBusyError();
  try {
    if (paths.isConfigured) await keepLedgerFiles(app, paths.journal);
    await before?.();
    // Was der Lauf in Journal und Eröffnungsbilanz schreibt, wird am Text mitgeschrieben: die Dateien danach zu lesen, nähme eine
    // Änderung, die während des Laufs dazukam, als eigene.
    const written = new Map<string, string>();
    let port = vault;
    if (paths.isConfigured) {
      const inner = vault ?? obsidianVaultPort(app);
      const ledgers = ledgerPaths(paths.journal);
      port = { ...inner, write: async (path, content) => { await inner.write(path, content); if (ledgers.includes(path)) written.set(path, content); } };
    }
    let result: NativeImportResult;
    try {
      result = await runNativeImport({ app, paths, ...(log ? { log } : {}), ...(port ? { vault: port } : {}) });
    } finally {
      // Auch ein abgebrochener Lauf kann das Journal schon geschrieben haben.
      await noteLedgerWritten(app, written);
    }
    if (result.files.length > 0) {
      const data = await accessor.loadData();
      await accessor.saveData({ ...data, lastReimportTimestamp: new Date().toISOString(), rulesAddedSinceReimport: 0 });
    }
    return result;
  } finally {
    guard.release();
  }
}
