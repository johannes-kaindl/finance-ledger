// vendored from obsidian-kit@0.171.1, src/apps/finance-ledger/obsidian/categorizer-rules/loader.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from 'obsidian';
import type { RuleNote } from '../../core/import/rules';
import { baseName } from '../../../../kit/rel-path';
import { unquietValue } from '../../../../kit/quiet-marks';

export interface CategorizerRule {
  pattern: string;
  patternType: 'substring' | 'paypal-sub';
  ledgerAccount: string;
  priority: number;
  tags: string[];
  aliases: string[];
  noteFile: string;
  /** Vault-Pfad der Notiz (Schreibwege der Regel-Verwaltung). */
  path: string;
  /** Platz der Notiz in der Reihenfolge des Vaults (`compareRuleOrder`). */
  order?: number;
}

/** Die eine Abbildung auf die Form des Kerns, für Importer und Vorschau: `sourceFile` ist der Vault-Pfad. */
export const toRuleNote = (r: CategorizerRule): RuleNote => ({
  pattern: r.pattern, patternType: r.patternType, ledgerAccount: r.ledgerAccount, priority: r.priority, tags: r.tags, aliases: r.aliases,
  sourceFile: r.path, order: r.order,
});

export interface ConflictWarning {
  pattern: string;
  fileA: string;
  fileB: string;
}

export interface CategorizerRulesResult {
  counterpartyRules: CategorizerRule[];
  paypalRules: CategorizerRule[];
  conflicts: ConflictWarning[];
  /**
   * Notizen, die sich als `categorizer-rule` ausgeben, aber ein Pflichtfeld
   * leer lassen — sie werden verworfen.
   *
   * Bewusst gemeldet statt still übersprungen: eine halbfertige Regel sieht im
   * Vault vollständig aus und wirkt einfach nicht. Der Python-Importer prüfte
   * nur, ob der Schlüssel *vorhanden* ist, und schrieb bei leerem Wert ein
   * Konto namens `None` ins Journal — dort standen dadurch drei Wochen lang
   * zwei Buchungen auf einem Konto, das es nicht gibt.
   */
  incomplete: string[];
}

/** Eine Notiz mit `kategorie: categorizer-rule`, wie die Regel-Verwaltung sie sieht — auch veraltete und unvollständige. */
export interface RuleNoteEntry {
  path: string;
  name: string;
  deprecated: boolean;
  /** `null`, wenn ein Pflichtfeld fehlt oder der Typ unbekannt ist. */
  rule: CategorizerRule | null;
  /** Das Konto, auch bei unvollständigen Notizen; leer, wenn keins dasteht. */
  ledgerAccount: string;
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((t): t is string => t !== null && t !== undefined) : [];
}

/** Alle Regel-Notizen des Vaults aus dem Metadaten-Cache. Der eine Ort, der den Frontmatter-Vertrag liest. */
export function scanRuleNotes(app: App): RuleNoteEntry[] {
  const out: RuleNoteEntry[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const fm: Record<string, unknown> | undefined =
      app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) continue;
    if (fm['kategorie'] !== 'categorizer-rule') continue;

    const path = file.path ?? file.name;
    const name = file.name ?? baseName(path);
    const rawPattern = fm['pattern'];
    const rawPatternType = fm['pattern_type'];
    const rawLedgerAccount = fm['ledger_account'];
    const rawPriority = fm['priority'];

    // Ohne das unsichtbare Zeichen von `quietHead`: verglichen wird mit dem Text der Bank.
    const pattern: string | undefined = typeof rawPattern === 'string' ? unquietValue(rawPattern) : undefined;
    const patternType: string | undefined =
      typeof rawPatternType === 'string' ? rawPatternType : undefined;
    const ledgerAccount: string | undefined =
      typeof rawLedgerAccount === 'string' ? rawLedgerAccount : undefined;
    const priority: number | undefined = typeof rawPriority === 'number' ? rawPriority : undefined;

    let rule: CategorizerRule | null = null;
    if (pattern && (patternType === 'substring' || patternType === 'paypal-sub') && ledgerAccount && priority !== undefined) {
      rule = {
        pattern,
        patternType,
        ledgerAccount,
        priority: Number(priority),
        tags: strings(fm['tags']),
        aliases: strings(unquietValue(fm['aliases'])),
        noteFile: name,
        path,
        order: out.length,
      };
    }
    out.push({ path, name, deprecated: fm['deprecated'] === true, rule, ledgerAccount: ledgerAccount ?? '' });
  }
  return out;
}

export function loadCategorizerRules(app: App): CategorizerRulesResult {
  const cpRules: CategorizerRule[] = [];
  const ppRules: CategorizerRule[] = [];
  const conflicts: ConflictWarning[] = [];
  const incomplete: string[] = [];

  // pattern → filename of first occurrence (for conflict detection)
  const seenPatterns = new Map<string, string>();

  for (const entry of scanRuleNotes(app)) {
    if (entry.deprecated) continue;
    const rule = entry.rule;
    if (!rule) {
      incomplete.push(entry.name);
      continue;
    }

    // Conflict check: primary pattern + all aliases
    for (const p of [rule.pattern, ...rule.aliases]) {
      const existing = seenPatterns.get(p);
      if (existing) {
        conflicts.push({ pattern: p, fileA: existing, fileB: rule.noteFile });
      } else {
        seenPatterns.set(p, rule.noteFile);
      }
    }

    if (rule.patternType === 'paypal-sub') {
      ppRules.push(rule);
    } else {
      cpRules.push(rule);
    }
  }

  cpRules.sort((a, b) => a.priority - b.priority);
  ppRules.sort((a, b) => a.priority - b.priority);

  incomplete.sort();
  return { counterpartyRules: cpRules, paypalRules: ppRules, conflicts, incomplete };
}
