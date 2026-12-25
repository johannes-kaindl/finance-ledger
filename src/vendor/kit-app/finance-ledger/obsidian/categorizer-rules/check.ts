// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/categorizer-rules/check.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The check of a new rule pattern, shared by the live preview of the rule dialog and `finance-ledger:rule-check`.
import type { CategorizerRulesResult } from './loader';
import { slugifyPattern } from './writer';
import type { Transaction } from '../../core/parser/ledger';
import { previewMatchCount } from '../../core/views/helpers';

export interface RulePatternCheck {
  /** File name (without `.md`) the rule note would get. */
  slug: string;
  /** A note of that name is already in the rules folder. */
  noteExists: boolean;
  /** The pattern is already the pattern or an alias of a rule. */
  patternTaken: boolean;
  /** Matching postings that are still to be classified. */
  openMatches: number;
  /** Matching postings that are classified already and would be classified anew. */
  classifiedMatches: number;
}

/** What the rule dialog shows while a pattern is typed, and what it holds against saving (`noteExists`, `patternTaken`). */
export function checkRulePattern(
  pattern: string,
  patternType: 'substring' | 'paypal-sub',
  transactions: Transaction[],
  rules: CategorizerRulesResult,
  noteExists: (slug: string) => boolean,
): RulePatternCheck {
  const allRules = [...rules.counterpartyRules, ...rules.paypalRules];
  const baseSlug = slugifyPattern(pattern);
  const taken = allRules.some(r => r.noteFile.replace(/\.md$/, '') === baseSlug);
  const slug = patternType === 'paypal-sub' && taken ? `${baseSlug}-pp` : baseSlug;
  const { tbcMatches, nonTbcMatches } = previewMatchCount(pattern, transactions, patternType);
  return {
    slug,
    noteExists: noteExists(slug),
    patternTaken: allRules.some(r => r.pattern === pattern || r.aliases.includes(pattern)),
    openMatches: tbcMatches,
    classifiedMatches: nonTbcMatches,
  };
}
