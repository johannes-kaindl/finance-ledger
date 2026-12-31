// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/versions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Frühere Fassungen zurückholen: die Umsatz-CSVs, die der Import ersetzt hat, und Journal und Eröffnungsbilanz von vor einem Neuaufbau.
import { Notice, type App } from 'obsidian';
import { pickItem } from '../../../kit-obsidian/pick-note';
import { listFileSnapshots } from '../../../kit-obsidian/file-snapshot';
import { openSnapshotBrowser } from '../../../kit-obsidian/snapshot-browser';
import { errorMessage } from '../../../kit/error-message';
import { baseName } from '../../../kit/rel-path';
import { RULES_PLUGIN_ID } from './categorizer-rules/ops';
import { ledgerPaths, VERSION_LIMITS } from './keepVersions';
import { t } from '../strings';

/** Den Stände-Dialog des Kits für eine der `paths` öffnen; bei mehreren erst wählen lassen. */
export async function openVersions(app: App, paths: readonly string[], texts: { none: string; pick: string; restored: string }): Promise<void> {
  if (paths.length === 0) {
    new Notice(texts.none);
    return;
  }
  const only = paths.length === 1 ? paths[0] : undefined;
  const path = only ?? (await pickItem(app, { items: [...paths], itemText: baseName, placeholder: texts.pick }));
  if (path === null) return;
  openSnapshotBrowser(app, {
    pluginId: VERSION_LIMITS.pluginId,
    policy: VERSION_LIMITS.policy,
    path,
    binary: true,
    onRestored: () => { new Notice(texts.restored, 10_000); },
  });
}

/** Befehl „Frühere Fassung von Journal oder Eröffnungsbilanz zurückholen“. */
export async function openLedgerVersions(app: App, journal: string): Promise<void> {
  try {
    const found: string[] = [];
    for (const path of ledgerPaths(journal)) {
      if ((await listFileSnapshots(app, { pluginId: RULES_PLUGIN_ID, path })).stands.length > 0) found.push(path);
    }
    await openVersions(app, found, { none: t('ledgerVersions.none'), pick: t('ledgerVersions.pick'), restored: t('ledgerVersions.restored') });
  } catch (e) {
    new Notice(t('notice.genericError', errorMessage(e)));
  }
}
