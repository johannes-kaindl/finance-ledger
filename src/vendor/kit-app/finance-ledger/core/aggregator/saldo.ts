// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/core/aggregator/saldo.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Money, ZERO, roundToCents, type MoneyValue } from '../money';
import type { Transaction } from '../parser/ledger';
import type { OpeningBalance } from './openingBalances';
import { kontoTyp, type Kontenplan } from '../accounts/kontoTyp';

export interface AccountSaldo {
  account: string;
  saldoEur: number;
  postingCount: number;
  lastDate: string;
  hasOpeningBalance: boolean;
  standAm: string | null;
}

/**
 * Stand-Am-aware Saldo-Aggregation (Slice-8 Burst-B).
 *
 * Wenn `openingBalances`-Map übergeben:
 *   - Pro Konto wird `opening.amount` als Start-Saldo verwendet.
 *   - Nur Tx mit `tx.date > opening.standAm` werden auf den Anfangssaldo
 *     addiert (Vergangenheits-Tx schon im Anfangssaldo enthalten — keine
 *     Doppelzählung).
 *   - Konten ohne Opening-Balance fallen auf Tx-Sum-Komplett zurück
 *     (= heutiger Bug-State, aber via `hasOpeningBalance: false` markiert).
 *
 * Ohne `openingBalances`-Map:
 *   - Backward-compat: Sum aller Tx pro Aktiva-Konto (= pre-Slice-8-Verhalten).
 */
export function aggregateAccountSaldos(
  transactions: Transaction[],
  openingBalances?: Map<string, OpeningBalance>,
  plan?: Kontenplan,
): AccountSaldo[] {
  const map = new Map<
    string,
    {
      sum: MoneyValue;
      count: number;
      lastDate: string;
      hasOpeningBalance: boolean;
      standAm: string | null;
    }
  >();

  // Seed mit allen Anfangssalden — auch wenn kein Tx das Konto später anfasst,
  // soll das Konto im Saldo-Output auftauchen.
  if (openingBalances) {
    for (const [account, ob] of openingBalances.entries()) {
      if (kontoTyp(account, plan) !== 'asset') continue;
      map.set(account, {
        sum: new Money(ob.amount),
        count: 0,
        lastDate: ob.standAm,
        hasOpeningBalance: true,
        standAm: ob.standAm,
      });
    }
  }

  for (const tx of transactions) {
    for (const posting of tx.postings) {
      if (kontoTyp(posting.account, plan) !== 'asset') continue;
      const opening = openingBalances?.get(posting.account);
      // Der Anfangssaldo gilt für das Ende des Stand-Tags: Buchungen bis einschließlich diesem Tag stecken schon darin
      if (opening && tx.date <= opening.standAm) continue;

      const entry =
        map.get(posting.account) ??
        {
          sum: ZERO,
          count: 0,
          lastDate: '',
          hasOpeningBalance: false,
          standAm: null,
        };
      entry.sum = entry.sum.plus(posting.amountEur);
      entry.count++;
      if (tx.date > entry.lastDate) entry.lastDate = tx.date;
      map.set(posting.account, entry);
    }
  }

  return [...map.entries()]
    .map(([account, { sum, count, lastDate, hasOpeningBalance, standAm }]) => ({
      account,
      saldoEur: roundToCents(sum).toNumber(),
      postingCount: count,
      lastDate,
      hasOpeningBalance,
      standAm,
    }))
    .sort((a, b) => b.saldoEur - a.saldoEur);
}

/** The sum over the balances of the accounts, in cents (the total row of the dashboard card). */
export function totalSaldo(saldos: readonly AccountSaldo[]): number {
  return roundToCents(saldos.reduce((sum, s) => sum.plus(s.saldoEur), ZERO)).toNumber();
}
