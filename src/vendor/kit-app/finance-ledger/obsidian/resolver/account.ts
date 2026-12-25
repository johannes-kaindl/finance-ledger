// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/resolver/account.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { normalizePath, TFile, type App } from 'obsidian';
import { cleanAccountName } from '../../../../kit/hledger-accounts';
import { loadCategorizerRules } from '../categorizer-rules/loader';

/** Vergleicht die Namen, wie der Import sie schreibt: in einer Notiz kann ein Konto noch mit doppeltem Leerzeichen oder einem Kommentar dahinter stehen. */
export function resolveAccountNote(account: string, app: App): TFile | null {
  const wanted = cleanAccountName(account);
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) continue;
    if ([fm['ledger_account'], fm['ledger_kategorie']].some((v: unknown) => typeof v === 'string' && cleanAccountName(v) === wanted)) {
      return file;
    }
  }
  return null;
}

/**
 * The categorizer-rule note for a counterparty — its "page" in this system,
 * where the account/tags/aliases for that payee live. Matched the same way the
 * TBC triage matches rules (pattern OR any alias is a substring of the payee),
 * so aliases resolve too. Returns null when the counterparty has no rule yet.
 */
export function resolveCounterpartyNote(counterparty: string, rulesFolder: string, app: App): TFile | null {
  const rules = loadCategorizerRules(app);
  const all = [...rules.counterpartyRules, ...rules.paypalRules];
  const cpLower = counterparty.toLowerCase();
  const match = all.find(r =>
    [r.pattern, ...r.aliases].some(p => cpLower.includes(p.toLowerCase())),
  );
  if (!match) return null;
  return app.vault.getFileByPath(normalizePath(`${rulesFolder}/${match.noteFile}`));
}
