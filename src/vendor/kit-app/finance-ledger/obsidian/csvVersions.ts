// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/csvVersions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Frühere Fassungen der Umsatz-CSVs. Gesichert wird byte-genau (Bank-CSVs sind oft Latin-1, ein Text-Stand machte aus jedem Umlaut
// ein Ersatzzeichen); Aufbewahrung und Stände-Dialog teilen sie mit den Ledger-Dateien (`versions.ts`).
import { Notice, normalizePath, type App } from 'obsidian';
import { listSnapshotsAcross } from '../../../kit-obsidian/snapshot-across';
import { errorMessage } from '../../../kit/error-message';
import { isInFolder } from '../../../kit/folder-scope';
import { RULES_PLUGIN_ID } from './categorizer-rules/ops';
import { keepVersion } from './keepVersions';
import { openVersions } from './versions';
import { t } from '../strings';

/** Sichert die CSVs, die gleich ersetzt werden. Wirft beim ersten Fehlschlag: der Aufrufer schreibt dann nichts. */
export async function keepReplacedCsvs(app: App, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    const data = await app.vault.adapter.readBinary(path);
    const kept = await keepVersion(app, path, data);
    if (!kept.ok) throw new Error(t('notice.csvSnapshotFailed', path, kept.message));
  }
}

/** Die CSVs unter `umsatzDir`, zu denen es mindestens eine frühere Fassung gibt, sortiert. */
export async function csvPathsWithVersions(app: App, umsatzDir: string): Promise<string[]> {
  const all = await listSnapshotsAcross(app);
  const own = all.find((p) => p.pluginId === RULES_PLUGIN_ID)?.files ?? [];
  const folder = normalizePath(umsatzDir);
  const paths = own.map((f) => f.path).filter((p) => p.toLowerCase().endsWith('.csv') && isInFolder(p, folder));
  return [...new Set(paths)].sort();
}

/** Befehl „Frühere Fassung einer Umsatz-CSV zurückholen“: CSV wählen, dann der Stände-Dialog des Kits (Zurückholen über die Bytes). */
export async function openCsvVersions(app: App, umsatzDir: string): Promise<void> {
  try {
    // Journal und Notizen stammen aus der CSV: sie ziehen erst mit dem nächsten Neuaufbau nach.
    await openVersions(app, await csvPathsWithVersions(app, umsatzDir), { none: t('csvVersions.none'), pick: t('csvVersions.pick'), restored: t('csvVersions.restored') });
  } catch (e) {
    new Notice(t('notice.genericError', errorMessage(e)));
  }
}
