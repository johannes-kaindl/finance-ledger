// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/obsidian/views/SaldoPanel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Notice } from 'obsidian';
import { readAccountBalances } from '../ledgerReads';
import { renderDiagnosticsBanner } from './diagnosticsBanner';
import { renderAccountsBanner } from './accountsBanner';
import { resolveAccountNote } from '../resolver/account';
import { formatMoneyAmount, type MoneyDisplay } from '../../core/views/helpers';
import { notConfiguredMessage, type ResolvedFinancePaths } from '../state/financePaths';
import type { FinancePanel } from './hub/panelTypes';
import { t } from '../../strings';
import { renderNotConfigured, renderNoJournal } from './emptyState';
import { openNote } from '../../../../kit-obsidian/open-note';
import { makeActivatable } from '../../../../kit-obsidian/activatable';

export class SaldoPanel implements FinancePanel {
  readonly id = 'saldo' as const;
  readonly label = t('panel.saldo.label');
  readonly icon = 'landmark';

  private container!: HTMLElement;

  constructor(
    private readonly app: App,
    private readonly getPaths: () => ResolvedFinancePaths,
    private readonly getDisplay: () => MoneyDisplay,
    private readonly rebuild?: () => Promise<void>,
  ) {}

  mount(container: HTMLElement): void {
    this.container = container;
    container.addClass('finance-plugin');
    container.addClass('fl-view');
  }

  onHide(): void {}
  destroy(): void {}

  async onShow(): Promise<void> {
    const container = this.container;
    container.empty();

    const paths = this.getPaths();
    if (!paths.isConfigured) {
      renderNotConfigured(container, this.app, notConfiguredMessage());
      return;
    }

    const balances = await readAccountBalances(this.app, paths);
    if (!balances) {
      renderNoJournal(container, this.app, t('saldo.noJournal', paths.journal));
      return;
    }
    const { openingBalances, saldos, diagnostics } = balances;

    renderDiagnosticsBanner(container, diagnostics);
    await renderAccountsBanner(container, this.app, paths, balances.transactions, this.rebuild);

    container.createEl('h4', { text: t('saldo.title'), cls: 'fl-section-title' });

    const hint = container.createEl('p', { cls: 'fl-hint' });
    hint.setText(
      openingBalances.size > 0
        ? t('saldo.hint.withOpening')
        : t('saldo.hint.withoutOpening')
    );

    const wrap = container.createDiv({ cls: 'fl-scroll' });

    const table = wrap.createEl('table', { cls: 'fl-table' });

    const thead = table.createTHead();
    const htr = thead.insertRow();
    for (const labelKey of ['saldo.col.account', 'saldo.col.balance', 'saldo.col.asOf', 'saldo.col.txSinceAsOf', 'saldo.col.lastTx']) {
      htr.createEl('th', { text: t(labelKey) });
    }

    const tbody = table.createTBody();
    for (const s of saldos) {
      const tr = tbody.insertRow();

      // Ohne die oberste Ebene („Assets:“) wie auf der Karte im Dashboard (alle Konten hier sind Vermögen) und mit Umbruch: sonst schob der Name in der Seitenleiste den Saldo aus dem Bild.
      const accountTd = tr.createEl('td', { cls: 'fl-clickable fl-acct-cell' });
      const chip = accountTd.createSpan({ cls: 'fl-acct-chip fl-link-affordance' });
      // Auch nach „:“ und „_“ darf er umbrechen. In einem eigenen Element, denn der Chip ist ein Flex-Container und machte aus jedem Stück eine Spalte.
      const label = chip.createSpan();
      for (const part of s.account.replace(/^[^:]+:/, '').match(/[^:_]*[:_]|[^:_]+/g) ?? []) {
        label.createSpan({ text: part });
        if (/[:_]$/.test(part)) label.createEl('wbr');
      }
      chip.title = s.account;
      chip.setAttribute('data-type', 'asset');
      makeActivatable(accountTd, (e) => {
        const file = resolveAccountNote(s.account, this.app);
        if (file) {
          void openNote(this.app, file, { event: e });
        } else {
          new Notice(t('notice.noAccountNote', s.account));
        }
      }, { role: 'link' });

      const saldo = formatMoneyAmount(s.saldoEur, 'balance', this.getDisplay());
      const saldoTd = tr.createEl('td', { text: saldo.text, cls: 'fl-money fl-num' });
      saldoTd.addClass(`is-${saldo.tone}`);

      const standAmTd = tr.createEl('td', { cls: 'fl-fs-lg' });
      if (s.hasOpeningBalance) {
        standAmTd.setText(s.standAm ?? '');
      } else {
        const dot = standAmTd.createSpan({ cls: 'fl-txn-state fl-mr-1' });
        dot.setAttribute('data-state', 'tbc');
        standAmTd.createSpan({ text: t('saldo.state.tbc') });
        standAmTd.addClass('fl-warning');
        standAmTd.title = t('saldo.openingTbcTitle', s.account);
      }

      tr.createEl('td', { text: String(s.postingCount), cls: 'fl-num' });

      tr.createEl('td', { text: s.lastDate });
    }

    if (saldos.length === 0) {
      const tr = tbody.insertRow();
      tr.createEl('td', { text: t('saldo.noAssets') })
        .setAttribute('colspan', '5');
    }
  }
}
