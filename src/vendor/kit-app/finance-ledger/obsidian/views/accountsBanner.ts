// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/obsidian/views/accountsBanner.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from 'obsidian';
import { mayLackAccounts, withoutAccount, type WithoutAccount } from '../../core/aggregator/withoutAccount';
import type { Transaction } from '../../core/parser/ledger';
import { kontenSourceFor } from '../kontenSource';
import type { ResolvedFinancePaths } from '../state/financePaths';
import { t } from '../../strings';

/** Sagt über „Dashboard“ und „Salden“, dass Buchungen auf dem Sammelkonto liegen, weil der Import ihr Konto nicht fand, und bietet den Neuaufbau an. Liegt keine dort oder ist `konten.yaml` nicht lesbar, bleibt der Platz leer. */
export async function renderAccountsBanner(
  parent: HTMLElement,
  app: App,
  paths: ResolvedFinancePaths,
  transactions: readonly Transaction[],
  rebuild?: () => Promise<void>,
): Promise<void> {
  if (!mayLackAccounts(transactions)) return;
  let found: WithoutAccount | null;
  try {
    found = withoutAccount(transactions, await kontenSourceFor(app, paths.kontenFile)());
  } catch {
    return;
  }
  if (!found) return;
  const banner = parent.createDiv({ cls: 'fl-diagnostics-banner fl-rebuild-hint' });
  banner.setAttribute('role', 'status');
  banner.createSpan({ text: t(found.spaces ? 'accounts.missing.spaces' : 'accounts.missing.number', String(found.count), found.ledger, paths.kontenFile) });
  if (!rebuild) return;
  const button = banner.createEl('button', { text: t('rules.rebuild.button'), cls: 'fl-fs-sm' });
  button.onclick = () => { void rebuild(); };
}
