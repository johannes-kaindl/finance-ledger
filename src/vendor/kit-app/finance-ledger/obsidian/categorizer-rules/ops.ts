// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/obsidian/categorizer-rules/ops.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Schreibwege der Regel-Verwaltung: bearbeiten, zusammenführen, Konto umbenennen, veraltete archivieren oder löschen.
//
// Jeder Weg läuft als EIN Lauf über den Kit-Baustein `run-snapshot`: erst alle Prüfungen (was nicht lesbar oder nicht änderbar ist, bricht ab, bevor etwas
// geschrieben ist), dann der Vorabstand aller betroffenen Dateien, dann die Schreibvorgänge, am Ende `finish` — auch nach einem Fehler mitten im Lauf, damit
// der Lauf rückholbar bleibt. Umbenannt und gelöscht wird über `vaultRunIo` (Vault-API: Umbenennen zieht Links nach, Löschen folgt der Papierkorb-Einstellung),
// Text ändert `replaceNote`: nur über dem Text, aus dem der neue gerechnet ist, und ein Schritt gilt erst, wenn der Text auf der Platte steht.
// Die Rückfrage stellt der Aufrufer, BEVOR er eine Funktion hier ruft.
import { parseYaml, type App } from 'obsidian';
import { patchFrontmatter, type FrontmatterPatchSpec } from '../../../../kit/frontmatter-patch';
import { locateFrontmatter, parseFrontmatter } from '../../../../kit/frontmatter';
import { quietHead, unquietValue } from '../../../../kit/quiet-marks';
import { replaceNote } from '../../../../kit-obsidian/edit-note';
import { startRunSnapshot, vaultRunIo, type RunHandle, type RunInfo, type RunSnapshotIo, type RunSnapshotOptions } from '../../../../kit-obsidian/run-snapshot';
import { errorMessage } from '../../../../kit/error-message';
import { baseName, noteName } from '../../../../kit/rel-path';
import { isInFolder } from '../../../../kit/folder-scope';
import { t } from '../../strings';
import { isLinkRetargetByMoves } from '../../../../kit/link-retarget';
import { mergedAliases } from '../../core/rules/ruleView';
import { localIso } from '../../../../kit/local-stamp';

/** Plugin-Id: Ablage der Läufe unter `<configDir>/plugins/finance-ledger/snapshots/by-run/` und Aufrufer-Kennung für `createNote`. */
export const RULES_PLUGIN_ID = 'finance-ledger';

/** So viele Läufe, die Notizen gelöscht haben, bleiben über die Staffelung hinaus; ältere dünnt die Kit-GFS aus wie jeden Lauf. */
export const DELETE_RUNS_KEPT = 50;

/** Hat der Lauf eine Notiz gelöscht? `meta.removes` steht schon vor der ersten Änderung da und zählt auch für einen abgebrochenen Lauf. */
const removedSomething = (run: RunInfo): boolean =>
  run.manifest.meta?.['removes'] === true || run.manifest.entries.some((e) => e.existed && e.movedFrom === undefined && e.afterAbsent === true);

/**
 * Die Einstellungen JEDES Laufs der Regel-Verwaltung — jeder Lauf dünnt am Ende alle aus. Gelöschte Notizen sind nur über ihren Lauf sicher
 * zurückholbar (der Papierkorb kann auf „endgültig löschen“ stehen), deshalb fallen diese Läufe nicht durch spätere desselben Tages heraus.
 */
export const RULE_RUN_OPTIONS: RunSnapshotOptions = {
  pluginId: RULES_PLUGIN_ID,
  keep: (runs) => runs.filter(removedSomething).slice(0, DELETE_RUNS_KEPT).map((r) => r.id),
};

/** Art eines Laufs, steht in `manifest.meta.kind` und trägt die Beschriftung in der Stände-Liste. */
export type RuleRunKind = 'create' | 'edit' | 'merge' | 'rename' | 'archive' | 'delete' | 'restore';

export type MergeSourceMode = 'deprecate' | 'delete' | 'archive';

export interface RuleChanges {
  pattern: string;
  patternType: 'substring' | 'paypal-sub';
  ledgerAccount: string;
  priority: number;
  /** Fehlt: die Zeile in der Notiz bleibt, wie sie ist (auch eine Form, die der Dialog nicht zeigen kann). */
  tags?: string[];
  aliases?: string[];
  notes?: string;
}

export interface RuleRunResult {
  /** Der Lauf, über den sich alles zurückholen lässt; `null`, wenn nichts zu schreiben war. */
  runId: string | null;
  /** Pfade, die geschrieben, verschoben oder gelöscht wurden. */
  changed: string[];
  /** Pfade, die bei der Ausführung nicht (mehr) zur Aktion passten und unberührt blieben. */
  skipped: string[];
}

/** Ein Lauf scheiterte. `runId` gesetzt: schon Geschriebenes (`changed`) lässt sich darüber zurückholen. */
export class RuleRunError extends Error {
  constructor(message: string, readonly runId: string | null, readonly changed: string[]) {
    super(message);
  }
}

/** Scheitert vor dem ersten Schreibvorgang: eine Notiz passt nicht (mehr) zur Aktion. */
export class RuleCheckError extends Error {}

interface Step {
  path: string;
  run: (io: RunSnapshotIo) => Promise<void>;
  /** Ziel eines Umbenennens: dann `captureMove` statt `capture`. */
  moveTo?: string;
  /** Der Schritt löscht die Notiz. */
  removes?: boolean;
}

/** Führt die Schritte als einen Lauf aus. Ohne Schritte entsteht kein Lauf. */
export async function runRuleSteps(
  app: App,
  kind: RuleRunKind,
  label: string,
  steps: readonly Step[],
): Promise<{ runId: string | null; changed: string[] }> {
  if (steps.length === 0) return { runId: null, changed: [] };
  const io = vaultRunIo(app);
  let handle: RunHandle;
  try {
    const meta = steps.some((s) => s.removes) ? { kind, removes: true } : { kind };
    // Derselbe `io` für Vorabstand und Schreiben: Er merkt, wenn dazwischen getippt wurde, und überschreibt es nicht.
    handle = await startRunSnapshot(app, { ...RULE_RUN_OPTIONS, io, origin: label, meta });
    // Alle Vorabstände VOR der ersten Änderung: scheitert einer, ist noch nichts geschrieben.
    await handle.capture(steps.filter((s) => s.moveTo === undefined).map((s) => s.path));
    for (const s of steps) if (s.moveTo !== undefined) await handle.captureMove(s.path, s.moveTo);
  } catch (error) {
    throw new RuleRunError(errorMessage(error), null, []);
  }
  const changed: string[] = [];
  try {
    for (const step of steps) {
      await step.run(io);
      changed.push(step.moveTo ?? step.path);
    }
  } catch (error) {
    // `finish` hält auch den halben Stand fest, sonst gälte er beim Zurückholen als ungeprüft.
    await handle.finish().catch(() => undefined);
    throw new RuleRunError(errorMessage(error), handle.id, changed);
  }
  try {
    await handle.finish();
  } catch (error) {
    throw new RuleRunError(errorMessage(error), handle.id, changed);
  }
  return { runId: handle.id, changed };
}

interface ReadNote {
  path: string;
  text: string;
  data: Record<string, unknown>;
  /** `deprecated: true` als YAML-Wahrheitswert, wie Obsidian ihn liest (der Kit-Leser liefert nur Text, ein gequotetes `"true"` gilt nicht). */
  deprecated: boolean;
}

const DEPRECATED_TRUE = /^deprecated:[ \t]+(?:true|True|TRUE)[ \t]*(?:#.*)?\r?$/m;

/** Liest eine Regel-Notiz von der Platte (nicht aus dem Cache). `null`: fehlt oder ist keine Regel-Notiz. */
async function readRule(io: RunSnapshotIo, path: string): Promise<ReadNote | null> {
  const text = await io.read(path);
  if (text === null) return null;
  const data: Record<string, unknown> = parseFrontmatter(text).data;
  if (data['kategorie'] !== 'categorizer-rule') return null;
  return { path, text, data, deprecated: DEPRECATED_TRUE.test(locateFrontmatter(text)?.raw ?? '') };
}

async function requireRule(io: RunSnapshotIo, path: string): Promise<ReadNote> {
  const note = await readRule(io, path);
  if (!note) throw new RuleCheckError(`${path}: not a categorizer rule note (any more)`);
  return note;
}

function patched(note: ReadNote, set: NonNullable<FrontmatterPatchSpec['set']>): string {
  const result = patchFrontmatter(note.text, { set, listStyle: 'block' });
  if (!result.ok) {
    throw new RuleCheckError(`${note.path}: frontmatter cannot be changed (${result.reason}${result.key ? `, ${result.key}` : ''})`);
  }
  return quietHead(result.content, ['pattern', 'aliases'], parseYaml);
}

const changedMeanwhile = (path: string): RuleCheckError => new RuleCheckError(t('rules.noteChanged', noteName(path)));

/** Schreibt nur, wenn die Notiz noch den Text trägt, aus dem `text` gerechnet ist; danach steht er auf der Platte. */
function writeStep(app: App, note: ReadNote, text: string): Step {
  const { path } = note;
  return { path, run: async () => { if ((await replaceNote(app, path, note.text, text)) === 'stale') throw changedMeanwhile(path); } };
}

/**
 * Ändert eine Notiz, die gerade von `note.path` nach `to` verschoben wurde. Obsidian zieht dabei Links nach: Verweise auf sie selbst schreibt der Lauf mit dem Text von
 * vorher zurück, sonst fände der Rückholweg die Notiz nicht wieder; alles andere, auch Getipptes, bleibt stehen.
 */
async function writeMoved(app: App, io: RunSnapshotIo, note: ReadNote, to: string, change: (note: ReadNote) => string): Promise<void> {
  if ((await replaceNote(app, to, note.text, change(note))) !== 'stale') return;
  const now = await io.read(to);
  if (now === null) throw changedMeanwhile(to);
  const base = isLinkRetargetByMoves(note.text, now, [[note.path, to]]) ? note : { ...note, path: to, text: now };
  if ((await replaceNote(app, to, now, change(base))) === 'stale') throw changedMeanwhile(to);
}

/** Löscht nur, was seit dem Lesen gleich geblieben ist. */
function removeStep(note: ReadNote): Step {
  const { path } = note;
  return { path, removes: true, run: async (io) => { if ((await io.read(path)) !== note.text) throw changedMeanwhile(path); await io.remove(path); } };
}

/** Bearbeitet eine Regel. Der Dateiname bleibt (Links und Verlauf hängen an ihm). */
export async function editRule(app: App, path: string, changes: RuleChanges, now = new Date()): Promise<RuleRunResult> {
  const note = await requireRule(vaultRunIo(app), path);
  const content = patched(note, {
    pattern: changes.pattern,
    pattern_type: changes.patternType,
    ledger_account: changes.ledgerAccount,
    priority: changes.priority,
    ...(changes.tags === undefined ? {} : { tags: changes.tags }),
    ...(changes.aliases === undefined ? {} : { aliases: changes.aliases }),
    ...(changes.notes === undefined ? {} : { notes: changes.notes }),
    updated: localIso(now),
  });
  const res = await runRuleSteps(app, 'edit', `edit ${baseName(path)}`, [writeStep(app, note, content)]);
  return { ...res, skipped: [] };
}

/** Ein freier Name in `folder`: `name.md`, sonst `name 2.md`, `name 3.md`. */
async function freeTarget(io: RunSnapshotIo, folder: string, path: string, taken: Set<string>): Promise<string> {
  const name = baseName(path);
  const stem = name.replace(/\.md$/i, '');
  for (let n = 1; n < 1000; n++) {
    const candidate = `${folder}/${n === 1 ? name : `${stem} ${n}.md`}`;
    if (!taken.has(candidate) && (await io.read(candidate)) === null) {
      taken.add(candidate);
      return candidate;
    }
  }
  throw new RuleCheckError(`no free file name for ${name} in ${folder}`);
}

export interface MergeOptions {
  sourcePath: string;
  targetPath: string;
  mode: MergeSourceMode;
  /** Pflicht bei `archive`. */
  archiveFolder: string;
  now?: Date;
}

/**
 * Führt die Quelle ins Ziel: Muster und Aliase der Quelle werden Aliase des Ziels (der Importer wertet sie aus, `buildRules`). Die Quelle wird je nach
 * Stellung als veraltet markiert, gelöscht oder als veraltet markiert und in den Archivordner verschoben (der Loader liest Regeln aus dem ganzen
 * Vault, das Verschieben allein nähme sie nicht außer Kraft). Das Ziel wird zuerst geschrieben: bricht der Lauf dazwischen ab, steht das Muster
 * doppelt (Konflikt), aber nie nirgends.
 */
export async function mergeRules(app: App, options: MergeOptions): Promise<RuleRunResult> {
  const { sourcePath, targetPath, mode, archiveFolder } = options;
  const now = options.now ?? new Date();
  if (sourcePath === targetPath) throw new RuleCheckError('source and target are the same note');
  const io = vaultRunIo(app);
  const source = await requireRule(io, sourcePath);
  const target = await requireRule(io, targetPath);
  if (source.deprecated || target.deprecated) {
    throw new RuleCheckError('a deprecated rule cannot be merged');
  }
  if (source.data['pattern_type'] !== target.data['pattern_type']) {
    throw new RuleCheckError('source and target have different pattern types');
  }
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => unquietValue(x)) : []);
  const pattern = (note: ReadNote): string => {
    const value = note.data['pattern'];
    if (typeof value !== 'string' || value === '') throw new RuleCheckError(`${note.path}: the rule has no pattern`);
    return unquietValue(value);
  };
  const written = target.data['aliases'];
  if (typeof written === 'string' && written.trim() !== '') {
    throw new RuleCheckError(`${targetPath}: aliases is not a list — merging would drop it`);
  }
  const aliases = mergedAliases(
    { pattern: pattern(target), aliases: list(target.data['aliases']) },
    { pattern: pattern(source), aliases: list(source.data['aliases']) },
  );
  const steps: Step[] = [writeStep(app, target, patched(target, { aliases, updated: localIso(now) }))];
  const deprecated = (note: ReadNote): string => patched(note, { deprecated: true, updated: localIso(now) });
  if (mode === 'delete') {
    steps.push(removeStep(source));
  } else if (mode === 'deprecate') {
    steps.push(writeStep(app, source, deprecated(source)));
  } else {
    checkArchiveFolder(archiveFolder);
    const to = await freeTarget(io, archiveFolder, sourcePath, new Set());
    deprecated(source); // Lässt sie sich nicht ändern, wirft es jetzt und nicht erst nach dem Verschieben.
    steps.push({ path: sourcePath, moveTo: to, run: async (w) => { await w.rename(sourcePath, to); await writeMoved(app, w, source, to, deprecated); } });
  }
  const res = await runRuleSteps(app, 'merge', `merge ${baseName(sourcePath)} into ${baseName(targetPath)}`, steps);
  return { ...res, skipped: [] };
}

function checkArchiveFolder(folder: string): void {
  if (folder.trim() === '') throw new RuleCheckError('no archive folder');
}

/** Setzt in allen Regel-Notizen mit genau `from` als Konto das Konto `to` (auch in veralteten). `paths`: die Kandidaten aus dem Cache; geprüft wird auf der Platte. */
export async function renameAccountInRules(
  app: App,
  paths: readonly string[],
  from: string,
  to: string,
  now = new Date(),
): Promise<RuleRunResult> {
  if (to.trim() === '' || /[\r\n]/.test(to)) throw new RuleCheckError('the new account name is empty');
  const io = vaultRunIo(app);
  const steps: Step[] = [];
  const skipped: string[] = [];
  for (const path of paths) {
    const note = await readRule(io, path);
    if (!note || note.data['ledger_account'] !== from) { skipped.push(path); continue; }
    steps.push(writeStep(app, note, patched(note, { ledger_account: to.trim(), updated: localIso(now) })));
  }
  const res = await runRuleSteps(app, 'rename', `rename account ${from} to ${to.trim()}`, steps);
  return { ...res, skipped };
}

/** Nur was auf der Platte eine Regel-Notiz mit `deprecated: true` ist, wird angefasst — eine fremde Notiz mit `deprecated: true` nie. */
async function deprecatedOnly(io: RunSnapshotIo, paths: readonly string[]): Promise<{ ok: ReadNote[]; skipped: string[] }> {
  const ok: ReadNote[] = [];
  const skipped: string[] = [];
  for (const path of paths) {
    const note = await readRule(io, path);
    if (note?.deprecated) ok.push(note);
    else skipped.push(path);
  }
  return { ok, skipped };
}

export async function archiveDeprecatedRules(app: App, paths: readonly string[], archiveFolder: string): Promise<RuleRunResult> {
  checkArchiveFolder(archiveFolder);
  const io = vaultRunIo(app);
  const { ok, skipped } = await deprecatedOnly(io, paths);
  const taken = new Set<string>();
  const steps: Step[] = [];
  for (const { path } of ok) {
    if (isInFolder(path, archiveFolder)) { skipped.push(path); continue; }
    const to = await freeTarget(io, archiveFolder, path, taken);
    steps.push({ path, moveTo: to, run: (w) => w.rename(path, to) });
  }
  const res = await runRuleSteps(app, 'archive', `archive ${steps.length} deprecated rules`, steps);
  return { ...res, skipped };
}

export async function deleteDeprecatedRules(app: App, paths: readonly string[]): Promise<RuleRunResult> {
  const { ok, skipped } = await deprecatedOnly(vaultRunIo(app), paths);
  const steps = ok.map(removeStep);
  const res = await runRuleSteps(app, 'delete', `delete ${steps.length} deprecated rules`, steps);
  return { ...res, skipped };
}
