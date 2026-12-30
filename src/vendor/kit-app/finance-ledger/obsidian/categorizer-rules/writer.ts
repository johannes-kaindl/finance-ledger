// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/obsidian/categorizer-rules/writer.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { normalizePath, parseYaml, type App, type TFile } from 'obsidian';
import type { CategorizerRule, CategorizerRulesResult, ConflictWarning } from './loader';
import { createNote } from '../../../../kit-obsidian/create-note';
import { safeFileName } from '../../../../kit-obsidian/safe-file-name';
import { startRunSnapshot } from '../../../../kit-obsidian/run-snapshot';
import { quoteScalar } from '../../../../kit/frontmatter';
import { quietHead } from '../../../../kit/quiet-marks';
import { RULE_RUN_OPTIONS, RULES_PLUGIN_ID } from './ops';
import { localDate, localIso } from '../../../../kit/local-stamp';

export interface CreateRuleParams {
  pattern: string;
  patternType: 'substring' | 'paypal-sub';
  ledgerAccount: string;
  tags: string[];
  aliases?: string[];
  notes?: string;
  priorityHint?: number;
}

export interface CreateRuleOptions {
  /**
   * Der Schreibvorgang als Lauf des Kit-Bausteins `run-snapshot`: sein Zurückholen löscht die angelegte Notiz wieder.
   * Optional, weil die Einheitstests den Schreibvorgang ohne Platte prüfen; im Produktivpfad setzt ihn das Regel-Modal.
   */
  snapshot?: boolean;
}

export interface CreateRuleResult {
  file: TFile;
  slug: string;
  priority: number;
  conflicts: ConflictWarning[];
}

/** Dateiname einer Regel ohne `.md`. Bleibt von einem Muster kein Zeichen übrig (etwa „€€“), heißt die Notiz `regel`; nur ein leeres Muster gibt `''`. */
export function slugifyPattern(pattern: string): string {
  const slug = pattern
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[.''']/g, '')
    .replace(/\+/g, '-und-')
    .replace(/&/g, '-und-')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug !== '' || pattern.trim() === '' ? slug : 'regel';
}

export function nextAvailablePriority(
  existing: CategorizerRule[],
  patternType: 'substring' | 'paypal-sub',
  hint?: number,
): number {
  const relevant = existing.filter(r => r.patternType === patternType);
  const used = new Set(relevant.map(r => r.priority));

  if (hint !== undefined) {
    const blockBase = Math.floor(hint / 100) * 100;
    for (let base = blockBase; base < blockBase + 100_000; base += 100) {
      for (let slot = base; slot < base + 100; slot += 10) {
        if (!used.has(slot)) return slot;
      }
    }
  }

  if (used.size === 0) return 100;
  return Math.max(...used) + 100;
}

function buildFrontmatter(
  params: CreateRuleParams,
  slug: string,
  priority: number,
  now: Date,
): string {
  const isoDate = localDate(now);
  const isoDateTime = localIso(now);

  const tags = params.tags;
  const aliases = params.aliases ?? [];

  const tagsYaml =
    tags.length > 0 ? tags.map(t => `  - ${quoteScalar(t)}`).join('\n') : '  - ';
  const aliasesYaml =
    aliases.length > 0 ? aliases.map(a => `  - ${quoteScalar(a)}`).join('\n') : '  - ';

  return (
    `---\n` +
    `kategorie: categorizer-rule\n` +
    `pattern: ${quoteScalar(params.pattern)}\n` +
    `pattern_type: ${params.patternType}\n` +
    `ledger_account: ${quoteScalar(params.ledgerAccount)}\n` +
    `priority: ${priority}\n` +
    `tags:\n${tagsYaml}\n` +
    `aliases:\n${aliasesYaml}\n` +
    `notes: ${params.notes ? quoteScalar(params.notes) : '""'}\n` +
    `deprecated: false\n` +
    `created_by: jay-plugin\n` +
    `created_at: ${isoDate}\n` +
    `title: ${slug}\n` +
    `type: 📝 Notiz\n` +
    `status: 🌱 Entwurf\n` +
    `created: ${isoDateTime}\n` +
    `updated: ${isoDateTime}\n` +
    `---\n`
  );
}

export async function createCategorizerRule(
  app: App,
  rulesFolder: string,
  params: CreateRuleParams,
  existingRules: CategorizerRulesResult,
  options?: CreateRuleOptions,
): Promise<CreateRuleResult> {
  const baseSlug = slugifyPattern(params.pattern);

  const allRules: CategorizerRule[] = [
    ...existingRules.counterpartyRules,
    ...existingRules.paypalRules,
  ];

  // Paypal-sub collision: if slug already used by any existing note → append -pp
  const existingSlugs = new Set(allRules.map(r => r.noteFile.replace(/\.md$/, '')));
  let slug =
    params.patternType === 'paypal-sub' && existingSlugs.has(baseSlug)
      ? `${baseSlug}-pp`
      : baseSlug;

  // Guarantee a unique filename: two patterns can slugify identically (e.g.
  // "REWE" and "rewe."), which would make app.vault.create throw
  // "file already exists". Append a numeric suffix until the slug is free.
  if (existingSlugs.has(slug)) {
    let n = 2;
    while (existingSlugs.has(`${slug}-${n}`)) n++;
    slug = `${slug}-${n}`;
  }

  const priority = nextAvailablePriority(allRules, params.patternType, params.priorityHint);

  // Conflict detection: new pattern + aliases against existing patterns + aliases
  const seenPatterns = new Map<string, string>();
  for (const rule of allRules) {
    for (const p of [rule.pattern, ...rule.aliases]) {
      seenPatterns.set(p, rule.noteFile);
    }
  }

  const conflicts: ConflictWarning[] = [];
  for (const p of [params.pattern, ...(params.aliases ?? [])]) {
    const existing = seenPatterns.get(p);
    if (existing) {
      conflicts.push({ pattern: p, fileA: existing, fileB: `${slug}.md` });
    }
  }

  // Schnappschuss VOR dem Schreiben. Scheitert er, wird nicht geschrieben: eine
  // Sicherung, die man im Fehlerfall überspringt, ist keine.
  // Gesichert wird der Name, unter dem `createNote` wirklich anlegt: dieselbe Bereinigung (`filename-sanitizer` oder Kit), sonst zeigte der Lauf
  // auf eine Datei, die es nicht gibt, und die Regel bliebe beim Zurückholen liegen.
  const folder = normalizePath(rulesFolder.trim());
  const fileName = safeFileName(app, `${slug}.md`, { caller: RULES_PLUGIN_ID }).name;
  const path = folder === '' || folder === '/' ? fileName : `${folder}/${fileName}`;
  const run = options?.snapshot
    ? await startRunSnapshot(app, { ...RULE_RUN_OPTIONS, origin: `create ${fileName}`, meta: { kind: 'create' } })
    : null;
  await run?.capture([path]);

  // Muster und Aliase kommen meist aus dem Namen der Gegenseite (`pure/quiet-marks`); gelesen werden sie durch `unquietValue`.
  const content = quietHead(buildFrontmatter(params, slug, priority, new Date()), ['pattern', 'aliases'], parseYaml);
  // Kit `createNote` (Welle 39): reserviert den Pfad gegen ein gleichzeitiges Anlegen (Obsidians `vault.create` ueberschreibt sonst still) und
  // legt den Ordner an. `ifExists: "reject"`: der Slug steht auch im Frontmatter, ein nummerierter Dateiname liefe auseinander; ein belegter Name
  // ist wie bisher ein Fehler (vorher warf `vault.create` „file already exists“).
  let file: TFile;
  try {
    const made = await createNote(app, { folder: rulesFolder, name: slug, content, caller: RULES_PLUGIN_ID, ifExists: 'reject' });
    if (!made.ok) throw new Error(made.message);
    if (run && made.path !== path) {
      // Zwei Antworten der Bereinigung auf denselben Namen: eine Notiz, die der Lauf nicht kennt, bleibt nicht liegen.
      await app.fileManager.trashFile(made.file);
      throw new Error(`${made.path}: unexpected file name (expected ${path}), nothing was created`);
    }
    file = made.file;
  } finally {
    await run?.finish();
  }

  return { file, slug, priority, conflicts };
}
