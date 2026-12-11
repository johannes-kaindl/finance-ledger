// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/categorizer-rules/history.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Frühere Stände der Regel-Notizen und der Weg zurück.
//
// Zwei Quellen: die Läufe des Kit-Bausteins `run-snapshot` (seit 0.15.0 jeder Schreibvorgang der Regel-Verwaltung) und die Schnappschüsse der
// Fassungen bis 0.14.x, je eine JSON-Datei `rules-<Stempel>.json` unter `<Finanzordner>/.fl-snapshots/`. Die alten werden nur gelesen: nicht
// mehr rotiert, nicht umgeschrieben, nicht gelöscht (es kommen keine neuen dazu), und sie bleiben hier zurückholbar.
//
// Zurückgeholt wird ohne Nachfrage-Zwang nur, was seit dem Lauf unverändert ist. Der Journal-Neuaufbau schreibt den Übersichts-Block der
// Regel-Notizen neu, danach gelten sie als geändert: wer sie trotzdem zurückholt (`force`), bekommt davor einen eigenen Lauf über den jetzigen Stand.
import { normalizePath, type App } from 'obsidian';
import { listRuns, restoreRun, startRunSnapshot, vaultRunIo, type RestoreRunResult, type RunInfo } from '../../../../kit-obsidian/run-snapshot';
import { isSafeRunPath } from '../../../../kit/run-manifest';
import { stampedName, timeFromStampedName } from '../../../../kit/rotation';
import { baseName } from '../../../../kit/rel-path';
import { isInFolder } from '../../../../kit/folder-scope';
import { isRecord } from '../../../../kit/is-record';
import { RULE_RUN_OPTIONS, RULES_PLUGIN_ID, RuleRunError, runRuleSteps, type RuleRunKind } from './ops';

const LEGACY_AFFIXES = { prefix: 'rules-', suffix: '.json' } as const;
const KINDS: readonly RuleRunKind[] = ['create', 'edit', 'merge', 'rename', 'archive', 'delete', 'restore'];

export interface HistoryEntry {
  /** Lauf-Id (`snapshots/by-run/…`) oder Vault-Pfad eines alten Schnappschusses. */
  id: string;
  legacy: boolean;
  time: number;
  /** `null` bei alten Schnappschüssen. */
  kind: RuleRunKind | null;
  /** Der Anlass, wie ihn der Lauf festgehalten hat. */
  label: string;
  /** Zahl der gesicherten Dateien. */
  files: number;
}

function runEntry(run: RunInfo): HistoryEntry {
  const kind = run.manifest.meta?.['kind'];
  return {
    id: run.id,
    legacy: false,
    time: run.time,
    kind: KINDS.includes(kind as RuleRunKind) ? (kind as RuleRunKind) : null,
    label: run.manifest.origin,
    files: run.manifest.entries.length,
  };
}

interface LegacySnapshot {
  folder: string;
  reason: string;
  files: { path: string; content: string }[];
}

function parseLegacy(text: string): LegacySnapshot | null {
  let value: unknown;
  try { value = JSON.parse(text) as unknown; } catch { return null; }
  if (!isRecord(value) || typeof value['folder'] !== 'string' || !Array.isArray(value['files'])) return null;
  const files: LegacySnapshot['files'] = [];
  for (const f of value['files'] as unknown[]) {
    if (!isRecord(f) || typeof f['path'] !== 'string' || typeof f['content'] !== 'string') return null;
    files.push({ path: f['path'], content: f['content'] });
  }
  return { folder: value['folder'], reason: typeof value['reason'] === 'string' ? value['reason'] : '', files };
}

/** Nur Namen, die die alte Fassung selbst so geschrieben hat (Rundlauf Name → Zeit → Name). */
function legacyTime(name: string): number | null {
  const time = timeFromStampedName(name);
  return time !== null && stampedName(time, LEGACY_AFFIXES) === name ? time : null;
}

async function legacyEntries(app: App, folder: string): Promise<HistoryEntry[]> {
  if (folder === '') return [];
  const adapter = app.vault.adapter;
  const dir = normalizePath(folder);
  if (!(await adapter.exists(dir))) return [];
  const out: HistoryEntry[] = [];
  for (const path of (await adapter.list(dir)).files) {
    const time = legacyTime(baseName(path));
    if (time === null) continue;
    const snapshot = parseLegacy(await adapter.read(path));
    if (snapshot) out.push({ id: path, legacy: true, time, kind: null, label: snapshot.reason, files: snapshot.files.length });
  }
  return out;
}

/** Alle Stände, neueste zuerst. */
export async function listHistory(app: App, legacyFolder: string): Promise<HistoryEntry[]> {
  const { runs } = await listRuns(app, { pluginId: RULES_PLUGIN_ID });
  const entries = [...runs.map(runEntry), ...(await legacyEntries(app, legacyFolder))];
  return entries.sort((a, b) => b.time - a.time);
}

export interface RestorePlan {
  /** Dateien, die sich ohne Weiteres zurückholen lassen (seit dem Lauf unverändert). */
  clean: string[];
  /** Seit dem Lauf geändert, ungeprüft oder verschwunden: nur mit `force`. */
  changed: string[];
  /** Nicht zurückholbar: die Sicherung fehlt oder am Herkunftsort liegt eine fremde Datei. */
  blocked: string[];
}

export const nothingToRestore = (plan: RestorePlan): boolean => plan.clean.length + plan.changed.length === 0;

/** Was ein Zurückholen täte, ohne etwas zu schreiben. */
export async function planRestore(app: App, entry: HistoryEntry): Promise<RestorePlan> {
  const plan: RestorePlan = { clean: [], changed: [], blocked: [] };
  if (entry.legacy) {
    // Ein alter Schnappschuss kennt keinen Stand nach dem Lauf: jede abweichende Datei gilt als geändert.
    const io = vaultRunIo(app);
    for (const f of (await readLegacy(app, entry.id)).files) {
      const now = await io.read(f.path);
      if (now === f.content) continue;
      (now === null ? plan.clean : plan.changed).push(f.path);
    }
    return plan;
  }
  const { steps } = await restoreRun(app, { pluginId: RULES_PLUGIN_ID, id: entry.id, dryRun: true });
  for (const step of steps) {
    if (step.decision === 'done') continue;
    if (step.decision === 'restore') plan.clean.push(step.path);
    else if (step.decision === 'taken' || step.decision === 'missing') plan.blocked.push(step.path);
    else plan.changed.push(step.path);
  }
  return plan;
}

export interface RestoreResult {
  restored: string[];
  /** Nicht zurückgeholt (geändert ohne `force`, oder nicht zurückholbar). */
  left: string[];
  /** Lauf über den Stand vor einem erzwungenen Zurückholen; über ihn führt der Weg wieder vor. */
  safetyRunId: string | null;
}

/** Liest einen alten Schnappschuss und nimmt nur Pfade an, die unter seinem Regel-Ordner liegen: die Datei steht im Vault und ist von Hand änderbar. */
async function readLegacy(app: App, path: string): Promise<LegacySnapshot> {
  const snapshot = parseLegacy(await app.vault.adapter.read(path));
  if (!snapshot) throw new Error(`${path}: not a readable snapshot`);
  for (const f of snapshot.files) {
    if (!isSafeRunPath(f.path) || !/\.md$/i.test(f.path) || !isInFolder(f.path, snapshot.folder)) {
      throw new Error(`${path}: unsafe path ${JSON.stringify(f.path)}`);
    }
  }
  return snapshot;
}

/**
 * Holt einen Stand zurück. Ohne `force` bleiben seither geänderte Dateien liegen. Mit `force` wird zuerst der jetzige Stand der betroffenen
 * Dateien als eigener Lauf gesichert. Gelöscht wird nur, was der Lauf selbst angelegt hatte; ein alter Schnappschuss löscht nie.
 */
export async function restoreHistory(app: App, entry: HistoryEntry, options: { force?: boolean } = {}): Promise<RestoreResult> {
  const plan = await planRestore(app, entry);
  const force = options.force === true;
  if (entry.legacy) {
    const snapshot = await readLegacy(app, entry.id);
    const wanted = new Set([...plan.clean, ...(force ? plan.changed : [])]);
    const steps = snapshot.files
      .filter((f) => wanted.has(f.path))
      .map((f) => ({ path: f.path, run: (io: ReturnType<typeof vaultRunIo>) => io.write(f.path, f.content) }));
    const res = await runRuleSteps(app, 'restore', `before restoring ${baseName(entry.id)}`, steps);
    return { restored: res.changed, left: force ? [] : plan.changed, safetyRunId: res.runId };
  }
  if (!force || plan.changed.length === 0) {
    return restoreResult(await restoreRun(app, { pluginId: RULES_PLUGIN_ID, id: entry.id }), null);
  }
  // Erst den jetzigen Stand aller betroffenen Dateien sichern, dann überschreiben; `finish` (und sein Ausdünnen) erst nach dem Zurückholen.
  const { runs } = await listRuns(app, { pluginId: RULES_PLUGIN_ID });
  const wanted = new Set([...plan.clean, ...plan.changed]);
  const entries = (runs.find((r) => r.id === entry.id)?.manifest.entries ?? []).filter((e) => wanted.has(e.path));
  const paths = [...new Set(entries.flatMap((e) => (e.movedFrom === undefined ? [e.path] : [e.path, e.movedFrom])))];
  const safety = await startRunSnapshot(app, { ...RULE_RUN_OPTIONS, origin: `before restoring ${entry.label}`, meta: { kind: 'restore' } });
  await safety.capture(paths);
  try {
    return restoreResult(await restoreRun(app, { pluginId: RULES_PLUGIN_ID, id: entry.id, force: plan.changed }), safety.id);
  } finally {
    await safety.finish();
  }
}

function restoreResult(result: RestoreRunResult, safetyRunId: string | null): RestoreResult {
  if (result.failed.length > 0) {
    throw new RuleRunError(result.failed.map((f) => `${f.path}: ${f.message}`).join('; '), safetyRunId, result.restored);
  }
  return { restored: result.restored, left: result.refused.map((r) => r.path), safetyRunId };
}
