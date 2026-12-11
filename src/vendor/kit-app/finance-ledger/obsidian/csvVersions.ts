// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/csvVersions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Frühere Fassungen der Umsatz-CSVs. Gesichert wird byte-genau über den Kit-Baustein `file-snapshot` (Bank-CSVs sind oft Latin-1,
// ein Text-Stand machte aus jedem Umlaut ein Ersatzzeichen); Obsidians Dateiwiederherstellung erfasst nur Markdown.
import { FuzzySuggestModal, Notice, normalizePath, type App } from 'obsidian';
import { snapshotFile } from '../../../kit-obsidian/file-snapshot';
import { listSnapshotsAcross } from '../../../kit-obsidian/snapshot-across';
import { openSnapshotBrowser } from '../../../kit-obsidian/snapshot-browser';
import { errorMessage } from '../../../kit/error-message';
import { isInFolder } from '../../../kit/folder-scope';
import { RULES_PLUGIN_ID } from './categorizer-rules/ops';
import { t } from '../strings';

/**
 * Gesamtdeckel über alle CSV-Stände. Zehnmal die Kit-Vorgabe von 50 MiB: darüber löscht `file-snapshot` die ältesten Stände ohne
 * Meldung, und ein stiller Verlust ist bei Kontodaten teurer als der Plattenplatz.
 */
const CSV_MAX_TOTAL_BYTES = 500 * 1024 * 1024;

/** Sichert die CSVs, die gleich ersetzt werden. Wirft beim ersten Fehlschlag: der Aufrufer schreibt dann nichts. */
export async function keepReplacedCsvs(app: App, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    const data = await app.vault.adapter.readBinary(path);
    const kept = await snapshotFile(app, { pluginId: RULES_PLUGIN_ID, path, data, maxTotalBytes: CSV_MAX_TOTAL_BYTES });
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

class CsvPickModal extends FuzzySuggestModal<string> {
  constructor(app: App, private readonly paths: string[], private readonly picked: (path: string) => void) {
    super(app);
    this.setPlaceholder(t('csvVersions.pick'));
  }

  getItems(): string[] {
    return this.paths;
  }

  getItemText(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  onChooseItem(path: string): void {
    this.picked(path);
  }
}

/** Befehl „Frühere Fassung einer Umsatz-CSV zurückholen“: CSV wählen, dann der Stände-Dialog des Kits (Zurückholen über die Bytes). */
export async function openCsvVersions(app: App, umsatzDir: string): Promise<void> {
  try {
    const paths = await csvPathsWithVersions(app, umsatzDir);
    if (paths.length === 0) {
      new Notice(t('csvVersions.none'));
      return;
    }
    const show = (path: string): void => {
      openSnapshotBrowser(app, {
        pluginId: RULES_PLUGIN_ID,
        path,
        binary: true,
        // Journal und Notizen stammen aus der CSV: sie ziehen erst mit dem nächsten Neuaufbau nach.
        onRestored: () => { new Notice(t('csvVersions.restored'), 10_000); },
      });
    };
    const only = paths.length === 1 ? paths[0] : undefined;
    if (only !== undefined) show(only);
    else new CsvPickModal(app, paths, show).open();
  } catch (e) {
    new Notice(t('notice.genericError', errorMessage(e)));
  }
}
