// vendored from obsidian-kit@0.136.0, src/apps/finance-ledger/obsidian/ledgerReads.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Reads of the files in the finance folder, shared by the panels of the hub and the commands at the Obsidian CLI:
// one way from the paths to the values, drawn by one side and answered by the other.
import { normalizePath, type App } from 'obsidian';
import { parseLedgerWithDiagnostics, type LedgerParseResult } from '../core/parser/ledger';
import { parseOpeningBalances, type OpeningBalance } from '../core/aggregator/openingBalances';
import { aggregateAccountSaldos, type AccountSaldo } from '../core/aggregator/saldo';
import type { Kontenplan } from '../core/accounts/kontoTyp';
import type { ResolvedFinancePaths } from './state/financePaths';
import { loadKontenplan } from './views/kontenplan';

/** The journal, parsed with its findings; `null` when the file cannot be read. */
export async function readJournal(app: App, journalPath: string): Promise<LedgerParseResult | null> {
  let text: string;
  try {
    text = await app.vault.adapter.read(normalizePath(journalPath));
  } catch {
    return null;
  }
  return parseLedgerWithDiagnostics(text);
}

/** The opening balances; empty when the file is missing (every account then counts its movement only). */
export async function readOpeningBalances(app: App, path: string, plan: Kontenplan): Promise<Map<string, OpeningBalance>> {
  try {
    return parseOpeningBalances(await app.vault.adapter.read(normalizePath(path)), plan);
  } catch {
    return new Map();
  }
}

export interface AccountBalances extends LedgerParseResult {
  openingBalances: Map<string, OpeningBalance>;
  saldos: AccountSaldo[];
}

/** The balances of the asset accounts (opening balance plus movement since its date); `null` without a readable journal. */
export async function readAccountBalances(app: App, paths: ResolvedFinancePaths): Promise<AccountBalances | null> {
  const journal = await readJournal(app, paths.journal);
  if (!journal) return null;
  const plan = await loadKontenplan(app, paths.accounts);
  const openingBalances = await readOpeningBalances(app, paths.openingBalances, plan);
  return { ...journal, openingBalances, saldos: aggregateAccountSaldos(journal.transactions, openingBalances, plan) };
}
