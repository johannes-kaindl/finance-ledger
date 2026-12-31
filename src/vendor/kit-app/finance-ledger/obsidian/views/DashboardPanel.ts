// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/views/DashboardPanel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Notice, normalizePath } from 'obsidian';
import { parseLedgerWithDiagnostics, type Transaction } from '../../core/parser/ledger';
import { renderDiagnosticsBanner } from './diagnosticsBanner';
import { renderAccountsBanner } from './accountsBanner';
import { aggregateAccountSaldos, totalSaldo } from '../../core/aggregator/saldo';
import type { OpeningBalance } from '../../core/aggregator/openingBalances';
import { readOpeningBalances } from '../ledgerReads';
import { aggregateCategoryTotals } from '../../core/aggregator/category';
import { saveState } from '../state/filterState';
import { notSavedText, rebuildAndRecord } from '../rebuild';
import { buildAccountFilter, formatMoneyAmount, moneyCtx, type MoneyDisplay } from '../../core/views/helpers';
import type { DataAccessor } from './TBCPanel';
import { notConfiguredMessage, type ResolvedFinancePaths } from '../state/financePaths';
import type { FinancePanel, HubNavigate } from './hub/panelTypes';
import { getLang, t } from '../../strings';
import { renderNotConfigured } from './emptyState';
import { loadKontenplan } from './kontenplan';
import { KEIN_KONTENPLAN, type Kontenplan } from '../../core/accounts/kontoTyp';
import { localYearMonth } from '../../../../kit/local-stamp';
import { confirmRebuild } from '../ui/confirmOverwrite';
import { openNote } from '../../../../kit-obsidian/open-note';
import { errorMessage } from '../../../../kit/error-message';
import { makeActivatable } from '../../../../kit-obsidian/activatable';

// labelKey statt Klartext — Übersetzung erfolgt lazy am Render-Ort (t()), da
// dieses Modul-Level-Array vor registerI18n()/setLang() (im onload) importiert wird.
export const DASHBOARD_BASES: ReadonlyArray<{ labelKey: string; name: string }> = [
  { labelKey: 'dashboard.base.accounts', name: 'finanzen-konten' },
  { labelKey: 'dashboard.base.contracts', name: 'finanzen-vertraege' },
  { labelKey: 'dashboard.base.savingsGoals', name: 'finanzen-sparziele' },
  { labelKey: 'dashboard.base.monthlyReports', name: 'finanzen-monatsberichte' },
  { labelKey: 'dashboard.base.quarterlyReports', name: 'finanzen-quartalsberichte' },
  { labelKey: 'dashboard.base.annualReports', name: 'finanzen-jahresberichte' },
  { labelKey: 'dashboard.base.categories', name: 'finanzen-kategorien' },
  { labelKey: 'dashboard.base.payees', name: 'finanzen-empfaenger' },
];

// Only genuine actions remain here — tab navigation to the other panels is the
// hub's tab bar's job (the former "Open …" quick-actions were redundant).
export const DASHBOARD_QUICK_ACTIONS: ReadonlyArray<{ id: string; labelKey: string }> = [
  { id: 'import-csv', labelKey: 'dashboard.action.importCsv' },
  { id: 'reimport', labelKey: 'dashboard.action.reimport' },
];

export class DashboardPanel implements FinancePanel {
  readonly id = 'dashboard' as const;
  readonly label = t('panel.dashboard.label');
  readonly icon = 'layout-dashboard';

  private container!: HTMLElement;
  private plan: Kontenplan = KEIN_KONTENPLAN;

  constructor(
    private readonly app: App,
    private readonly accessor: DataAccessor | null,
    private readonly getPaths: () => ResolvedFinancePaths,
    private readonly navigate: HubNavigate,
    private readonly getDisplay: () => MoneyDisplay,
    private readonly rebuild?: () => Promise<void>,
  ) {}

  mount(container: HTMLElement): void {
    this.container = container;
    container.addClass('finance-plugin');
    container.addClass('finance-dashboard');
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

    // Diagnostics slot sits above the title so silent parse issues surface at
    // the very top of the view (filled after the journal read below).
    const diagnosticsSlot = container.createDiv();

    container.createEl('h3', { text: t('dashboard.title'), cls: 'finance-dashboard__title' });

    const grid = container.createDiv({ cls: 'finance-dashboard-grid' });

    this.plan = await loadKontenplan(this.app, paths.accounts);
    let txs: Transaction[] = [];
    let journalReadOk = false;
    try {
      const text = await this.app.vault.adapter.read(normalizePath(paths.journal));
      const { transactions, diagnostics } = parseLedgerWithDiagnostics(text);
      txs = transactions;
      renderDiagnosticsBanner(diagnosticsSlot, diagnostics);
      await renderAccountsBanner(diagnosticsSlot, this.app, paths, transactions, this.rebuild);
      journalReadOk = true;
    } catch {
      // graceful degrade — cards render placeholder
    }

    // Opening balances so the saldo card shows the real account balance
    // (opening balance + movement since the as-of date), not just movement.
    const openingBalances = await readOpeningBalances(this.app, paths.openingBalances, this.plan);

    let pluginData: { lastReimportTimestamp: string | null; rulesAddedSinceReimport: number } = {
      lastReimportTimestamp: null,
      rulesAddedSinceReimport: 0,
    };
    if (this.accessor) {
      try {
        const data = await this.accessor.loadData();
        pluginData = {
          lastReimportTimestamp: data.lastReimportTimestamp,
          rulesAddedSinceReimport: data.rulesAddedSinceReimport,
        };
      } catch {
        // keep defaults
      }
    }

    this.buildSaldoCard(grid, txs, journalReadOk, openingBalances);
    this.buildActivityCard(grid, pluginData, txs);
    this.buildQuickNavCard(grid);
    this.buildQuickActionsCard(grid);
    this.buildTopCategoriesCard(grid, txs, journalReadOk);
  }

  // ── Card factory ──────────────────────────────────────────────────────────

  private makeCard(grid: HTMLElement, title: string, cls: string, cardType?: string): HTMLElement {
    const card = grid.createDiv({ cls: `finance-dashboard-card fl-card ${cls}` });
    if (cardType) card.setAttribute('data-card', cardType);
    card.createEl('h4', { text: title, cls: 'fl-card__title' });
    return card;
  }

  // ── Card 1: Saldo-Übersicht ───────────────────────────────────────────────

  private buildSaldoCard(
    grid: HTMLElement,
    txs: Transaction[],
    readOk: boolean,
    openingBalances: Map<string, OpeningBalance>,
  ): void {
    const card = this.makeCard(grid, t('dashboard.card.saldo.title'), 'card-saldo', 'balance');

    if (!readOk) {
      card.createEl('p', { text: t('dashboard.card.saldo.noJournal'), cls: 'fl-empty' });
      return;
    }

    const saldos = aggregateAccountSaldos(txs, openingBalances, this.plan);
    if (saldos.length === 0) {
      card.createEl('p', { text: t('dashboard.card.saldo.noAssets'), cls: 'fl-empty' });
      return;
    }

    for (const s of saldos) {
      const row = card.createDiv({ cls: 'fl-stat-row' });
      const left = row.createSpan({ text: s.account.replace(/^[^:]+:/, ''), cls: 'fl-acct-chip fl-ellipsis fl-mr-2' });
      left.setAttribute('data-type', 'asset');
      const saldo = formatMoneyAmount(s.saldoEur, 'balance', this.getDisplay());
      const right = row.createSpan({ text: saldo.text, cls: 'fl-money fl-num' });
      right.addClass(`is-${saldo.tone}`);
    }

    card.createDiv({ cls: 'fl-divider' });

    const totalRow = card.createDiv({ cls: 'fl-total-row' });
    totalRow.createSpan({ text: t('common.total') });
    const totalFmt = formatMoneyAmount(totalSaldo(saldos), 'balance', this.getDisplay());
    const totalRight = totalRow.createSpan({ text: totalFmt.text, cls: 'fl-money' });
    totalRight.addClass(`is-${totalFmt.tone}`);

    const link = card.createEl('a', { text: t('dashboard.card.saldo.openLink'), cls: 'fl-card-link' });
    makeActivatable(link, (e) => { e.preventDefault(); this.navigate('saldo'); }, { role: 'link' });
  }

  // ── Card 2: Last Activity ─────────────────────────────────────────────────

  private buildActivityCard(
    grid: HTMLElement,
    data: { lastReimportTimestamp: string | null; rulesAddedSinceReimport: number },
    txs: Transaction[],
  ): void {
    const card = this.makeCard(grid, t('dashboard.card.activity.title'), 'card-activity', 'trend');

    const tsLine = card.createDiv({ cls: 'fl-stat-line' });
    tsLine.createSpan({ text: t('dashboard.card.activity.lastReimport'), cls: 'fl-muted' });
    const tsValue = data.lastReimportTimestamp
      ? new Date(data.lastReimportTimestamp).toLocaleString(getLang() === 'de' ? 'de-DE' : 'en')
      : t('dashboard.card.activity.never');
    tsLine.createSpan({ text: tsValue });

    const cntLine = card.createDiv({ cls: 'fl-stat-line' });
    cntLine.createSpan({ text: t('dashboard.card.activity.postings'), cls: 'fl-muted' });
    const totalPostings = txs.reduce((sum, tx) => sum + tx.postings.length, 0);
    cntLine.createSpan({ text: String(totalPostings) });

    const tbcLine = card.createDiv({ cls: 'fl-stat-line' });
    tbcLine.createSpan({ text: t('dashboard.card.activity.newRules'), cls: 'fl-muted' });
    tbcLine.createSpan({ text: String(data.rulesAddedSinceReimport) });

    const link = card.createEl('a', { text: t('dashboard.card.activity.openLink'), cls: 'fl-card-link' });
    makeActivatable(link, (e) => { e.preventDefault(); this.navigate('tbc'); }, { role: 'link' });
  }

  // ── Card 3: Quick-Navigation (Obsidian bases — not hub tabs) ───────────────

  private buildQuickNavCard(grid: HTMLElement): void {
    const card = this.makeCard(grid, t('dashboard.card.quicknav.title'), 'card-quicknav');

    const btnGrid = card.createDiv({ cls: 'fl-grid-2' });

    const basesFolder = this.getPaths().basesFolder;
    if (!this.app.vault.getFolderByPath(basesFolder)) {
      btnGrid.createSpan({ text: t('dashboard.card.quicknav.noBases'), cls: 'fl-empty' });
      return;
    }

    for (const base of DASHBOARD_BASES) {
      const btn = btnGrid.createEl('button', { text: t(base.labelKey), cls: 'fl-btn-compact' });
      btn.dataset.basesPath = `${basesFolder}/${base.name}`;
      btn.onclick = (e) => {
        // Eine fehlende Base legt `openNote` nicht an (anders als vorher `openLinkText`); der Nutzer erfährt, welche Datei fehlt.
        const path = `${basesFolder}/${base.name}`;
        void openNote(this.app, path, { event: e }).then((r) => {
          if (!r.ok) new Notice(t('notice.noteNotOpened', path));
        });
      };
    }
  }

  // ── Card 4: Quick-Actions ─────────────────────────────────────────────────

  private buildQuickActionsCard(grid: HTMLElement): void {
    const card = this.makeCard(grid, t('dashboard.card.quickactions.title'), 'card-quickactions');

    const wrap = card.createDiv({ cls: 'fl-vstack' });

    // Vollständig auf jeder Plattform: Import und Re-Import laufen seit 2026-10-03
    // im Plugin (node-frei), nicht mehr über den Importer-Subprozess. Die Auswahl
    // hier auszudünnen hätte danach keinen Grund mehr — und ein Hinweis
    // „nur lesbar auf Mobile" wäre schlicht falsch.
    for (const action of DASHBOARD_QUICK_ACTIONS) {
      const btn = wrap.createEl('button', { text: t(action.labelKey), cls: 'fl-btn-compact fl-text-left' });
      btn.dataset.actionId = action.id;
      btn.onclick = () => this.handleQuickAction(action.id, btn);
    }
  }

  private async handleQuickAction(id: string, btn: HTMLButtonElement): Promise<void> {
    switch (id) {
      case 'reimport':
        await this.triggerReimport(btn); return;
      case 'import-csv':
        this.openImportCsvViaCommand(); return;
    }
  }

  private openImportCsvViaCommand(): void {
    const commands = (this.app as { commands?: { executeCommandById?: (id: string) => boolean } }).commands;
    if (commands && typeof commands.executeCommandById === 'function') {
      commands.executeCommandById('finance-ledger:finance-import-csv');
    } else {
      new Notice(t('notice.importCsvCommandMissing'));
    }
  }

  private async triggerReimport(btn: HTMLButtonElement): Promise<void> {
    if (!this.accessor) {
      new Notice(t('notice.reimportUnavailable'));
      return;
    }
    if (!(await confirmRebuild(this.app))) return;
    btn.disabled = true;
    const originalLabel = btn.textContent ?? t('dashboard.action.reimport');
    btn.textContent = t('dashboard.action.reimportRunning');
    const startedAt = Date.now();
    try {
      // Der Lauf im Plugin, nicht mehr der Python-Subprozess: er schreibt Journal,
      // Kontenplan, Eröffnungsbilanz, die Stammdaten-Notizen, die Berichte und
      // die Kategorie-, Empfänger- und Tx-Typ-Notizen. Mandate, Sparziele und Regel-Rümpfe
      // (E7). Nur der Import-Report entsteht noch im Importer-CLI.
      const paths = this.getPaths();
      const result = await rebuildAndRecord({ app: this.app, paths, accessor: this.accessor });
      if (result.files.length === 0) {
        new Notice(t('notice.rebuildNoFiles', paths.umsatzDir));
        return;
      }
      const notSaved = notSavedText(result);
      new Notice(t('notice.reimportSuccess', Math.round((Date.now() - startedAt) / 1000)));
      if (notSaved !== null) new Notice(notSaved, 15_000);
      await this.onShow();
    } catch (err) {
      new Notice(t('notice.reimportError', errorMessage(err)));
    } finally {
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  }

  // ── Card 5: Top-3 Kategorien (aktueller Monat) ────────────────────────────

  private buildTopCategoriesCard(grid: HTMLElement, txs: Transaction[], readOk: boolean): void {
    const card = this.makeCard(grid, t('dashboard.card.topCategories.title'), 'card-top-categories', 'trend');

    if (!readOk) {
      card.createEl('p', { text: t('dashboard.card.saldo.noJournal'), cls: 'fl-empty' });
      return;
    }

    // Der laufende Monat des Nutzers, nicht der UTC-Monat: in der ersten Stunde des Monats (Ortszeit)
    // stünde sonst noch der Vormonat da.
    const ymPrefix = localYearMonth(new Date());
    const filtered = txs.filter(tx => tx.date.startsWith(ymPrefix));

    if (filtered.length === 0) {
      card.createEl('p', { text: t('dashboard.card.topCategories.noTx', ymPrefix), cls: 'fl-empty' });
      return;
    }

    const nodes = aggregateCategoryTotals(filtered, '', { typ: 'expense', plan: this.plan });
    const top3 = nodes
      .flatMap(n => n.children ?? [])
      .sort((a, b) => b.totalEur - a.totalEur)
      .slice(0, 3);

    if (top3.length === 0) {
      card.createEl('p', { text: t('dashboard.card.topCategories.noExpense'), cls: 'fl-empty' });
      return;
    }

    for (const node of top3) {
      const row = card.createDiv({ cls: 'fl-stat-row fl-link-affordance' });
      row.createSpan({ text: node.account.split(':').slice(-1)[0] });
      const amt = formatMoneyAmount(node.totalEur, moneyCtx(node.account, this.plan), this.getDisplay());
      const right = row.createSpan({ text: amt.text, cls: 'fl-money' });
      right.addClass(`is-${amt.tone}`);
      makeActivatable(row, () => this.openLedgerWithFilter(node.account));
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private openLedgerWithFilter(accountPrefix: string): void {
    // Fresh account-only filter (no inherited invisible kategorie/empfaenger).
    saveState(buildAccountFilter(accountPrefix));
    // Filter travels via the vault-scoped localStorage channel; ledger reads it
    // in onShow(). Just switch tabs.
    this.navigate('ledger');
  }
}
