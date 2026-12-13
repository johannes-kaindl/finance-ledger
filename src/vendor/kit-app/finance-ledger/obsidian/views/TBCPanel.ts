// vendored from obsidian-kit@0.151.0, src/apps/finance-ledger/obsidian/views/TBCPanel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Modal, Notice } from 'obsidian';
import { readJournal } from '../ledgerReads';
import { renderDiagnosticsBanner } from './diagnosticsBanner';
import { tbcTriage, formatMoneyAmount, flowCtxFromSign, buildImporterCommand, type MoneyDisplay } from '../../core/views/helpers';
import { loadCategorizerRules } from '../categorizer-rules/loader';
import { CategorizerRuleModal } from '../ui/categorizerRuleModal';
import { resolveCounterpartyNote } from '../resolver/account';
import { rebuildAndRecord, RebuildBusyError } from '../rebuild';
import type { PluginData } from '../types/plugin-data';
import { notConfiguredMessage, importerEnvFor, type ResolvedFinancePaths } from '../state/financePaths';
import type { FinancePanel } from './hub/panelTypes';
import { t } from '../../strings';
import { renderNotConfigured, renderNoJournal } from './emptyState';
import { writeClipboard } from '../../../../kit/clipboard';
import { confirmRebuild } from '../ui/confirmOverwrite';
import { openNote } from '../../../../kit-obsidian/open-note';
import { errorMessage } from '../../../../kit/error-message';

export type DataAccessor = {
  loadData: () => Promise<PluginData>;
  saveData: (data: PluginData) => Promise<void>;
};

class ImportErrorModal extends Modal {
  constructor(
    app: App,
    private readonly details: string,
    private readonly onRetry: () => void,
    private readonly importerCwd: string,
    private readonly env: Record<string, string> = {},
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl('h3', { text: t('tbc.importError.title') });
    contentEl.createEl('pre', { text: this.details || t('tbc.importError.noDetails'), cls: 'fl-pre' });

    const cmd = buildImporterCommand(this.importerCwd, this.env);
    const btnRow = contentEl.createDiv({ cls: 'fl-row-actions' });

    const btnRetry = btnRow.createEl('button', { text: t('tbc.importError.retry') });
    btnRetry.onclick = () => { this.close(); this.onRetry(); };

    const btnCopy = btnRow.createEl('button', { text: t('tbc.importError.copyCmd') });
    // Die Erfolgs-Notice haengt am onCopied-Callback, nicht neben dem Aufruf: vorher las
    // der Nutzer 'Kopiert!' auch dann, wenn writeText ablehnte (Fokusverlust im
    // unfokussierten Electron-Fenster, verweigerte Permission) — bei leerer Zwischenablage.
    btnCopy.onclick = () => {
      void writeClipboard(cmd, {
        onCopied: () => new Notice(t('tbc.importError.copied')),
        onFailed: () => new Notice(t('tbc.importError.copyFailed')),
      });
    };

    btnRow.createEl('button', { text: t('tbc.importError.close') }).onclick = () => this.close();
  }

  onClose(): void { this.contentEl.empty(); }
}

export class TBCPanel implements FinancePanel {
  readonly id = 'tbc' as const;
  readonly label = t('panel.tbc.label');
  readonly icon = 'tags';

  private container!: HTMLElement;
  private counterEl!: HTMLSpanElement;
  private tableBody!: HTMLTableSectionElement;
  private footerEl!: HTMLDivElement;
  private reimportBtn?: HTMLButtonElement;
  private bannerEl!: HTMLDivElement;
  // Dedicated slot for the non-fatal parse-diagnostics banner (M1). Separate
  // from bannerEl, which is the importer-progress banner.
  private diagnosticsEl!: HTMLDivElement;

  constructor(
    private readonly app: App,
    private readonly accessor: DataAccessor,
    private readonly getPaths: () => ResolvedFinancePaths,
    private readonly getDisplay: () => MoneyDisplay,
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

    if (!this.getPaths().isConfigured) {
      renderNotConfigured(container, this.app, notConfiguredMessage());
      return;
    }

    // Diagnostics banner sits at the very top so silent parse issues surface
    // above the header; refresh() fills it from the current journal.
    this.diagnosticsEl = container.createDiv();
    this.buildHeader(container);
    this.buildBanner(container);
    this.buildTable(container);
    this.buildFooter(container);
    await this.refresh();
  }

  // ── Header ─────────────────────────────────────────────────────────────

  private buildHeader(container: HTMLElement): void {
    const header = container.createDiv({ cls: 'fl-view-header' });

    header.createSpan({ text: t('tbc.header.title'), cls: 'fl-bold' });

    this.counterEl = header.createSpan({ cls: 'fl-badge' });

    header.createDiv({ cls: 'fl-spacer' });

    // Kein Desktop-Guard mehr: der Re-Import ist der Lauf im Plugin
    // (`runNativeImport`), nicht der Importer-Subprozess.
    this.reimportBtn = header.createEl('button', { text: t('tbc.header.reimportNow'), cls: 'fl-fs-sm' });
    this.reimportBtn.onclick = () => this.triggerReimport();
  }

  private updateCounter(count: number): void {
    this.counterEl.setText(t('tbc.counter', count));
  }

  private openCounterpartyNote(counterparty: string, event?: MouseEvent): void {
    const file = resolveCounterpartyNote(counterparty, this.getPaths().rulesFolder, this.app);
    if (file) {
      void openNote(this.app, file, { event });
    } else {
      new Notice(t('notice.noRuleNoteYet', counterparty));
    }
  }

  // ── Progress banner ────────────────────────────────────────────────────

  private buildBanner(container: HTMLElement): void {
    this.bannerEl = container.createDiv({ cls: 'fl-banner fl-hidden' });
  }

  private showBanner(text: string): void {
    this.bannerEl.removeClass('fl-hidden');
    this.bannerEl.setText(text);
  }

  private hideBanner(): void {
    this.bannerEl.addClass('fl-hidden');
  }

  // ── Re-Import with UI-lock ─────────────────────────────────────────────

  private async triggerReimport(): Promise<void> {
    if (!(await confirmRebuild(this.app))) return;
    const data = await this.accessor.loadData();
    const importerCwd = data.importerCwd;

    if (this.reimportBtn) {
      this.reimportBtn.disabled = true;
      this.reimportBtn.setText(t('dashboard.action.reimportRunning'));
    }
    this.showBanner(t('tbc.banner.running'));
    const startedAt = Date.now();

    try {
      // Fortschritt kommt jetzt aus dem Log-Port des Laufs statt aus den
      // stdout-Zeilen eines Subprozesses — dieselbe Banner-Anzeige, ein Kanal weniger.
      await rebuildAndRecord({
        app: this.app,
        paths: this.getPaths(),
        accessor: this.accessor,
        log: {
          info: (message) => { this.showBanner(message); },
          warn: (message) => { this.showBanner(message); },
        },
      });
      await this.onReimportSuccess();
      new Notice(t('notice.reimportSuccess', Math.round((Date.now() - startedAt) / 1000)));
    } catch (err) {
      // Kein Fehlerdialog, wenn nur ein anderer Neuaufbau läuft: es ist nichts gescheitert.
      if (err instanceof RebuildBusyError) {
        new Notice(err.message);
        return;
      }
      // Der Fehler trägt jetzt die Meldung des Laufs statt eines Python-Tracebacks.
      // Das Modal bleibt: es hält den Wiederholen-Knopf und den kopierbaren
      // CLI-Befehl — und den braucht es nach dem Umbau mehr als vorher, weil die
      // Berichte nur noch dort entstehen.
      new ImportErrorModal(
        this.app,
        errorMessage(err),
        () => { void this.triggerReimport(); },
        importerCwd,
        importerEnvFor(this.app, this.getPaths()),
      ).open();
    } finally {
      if (this.reimportBtn) {
        this.reimportBtn.disabled = false;
        this.reimportBtn.setText(t('tbc.header.reimportNow'));
      }
      this.hideBanner();
    }
  }

  async onReimportSuccess(): Promise<void> {
    const data = await this.accessor.loadData();
    this.updateCounter(data.rulesAddedSinceReimport);
    await this.refresh();
  }

  // ── Table ──────────────────────────────────────────────────────────────

  private buildTable(container: HTMLElement): void {
    const wrap = container.createDiv({ cls: 'fl-scroll' });

    const table = wrap.createEl('table', { cls: 'fl-table' });

    const thead = table.createTHead();
    const tr = thead.insertRow();
    // '#' keeps the count column narrow (the long "Transactions" label bloated
    // it); the title attribute keeps it understandable on hover.
    const headers: { labelKey?: string; label?: string; titleKey?: string; num?: boolean }[] = [
      { labelKey: 'common.counterparty' },
      { label: '#', titleKey: 'tbc.col.hashTitle', num: true },
      { labelKey: 'common.amountEur' },
      { label: '' },
    ];
    for (const h of headers) {
      const th = tr.createEl('th', { text: h.labelKey ? t(h.labelKey) : (h.label ?? '') });
      if (h.titleKey) th.setAttribute('title', t(h.titleKey));
      if (h.num) th.addClass('fl-num');
    }

    this.tableBody = table.createTBody();
  }

  private buildFooter(container: HTMLElement): void {
    this.footerEl = container.createDiv({ cls: 'fl-view-footer' });
  }

  // ── Refresh ────────────────────────────────────────────────────────────

  async refresh(): Promise<void> {
    const journal = await readJournal(this.app, this.getPaths().journal);
    if (!journal) {
      this.diagnosticsEl.empty();
      this.tableBody.empty();
      this.footerEl.empty();
      renderNoJournal(this.footerEl, this.app, t('tbc.noJournal'));
      return;
    }

    const { transactions: allTxs, diagnostics } = journal;
    this.diagnosticsEl.empty();
    renderDiagnosticsBanner(this.diagnosticsEl, diagnostics);
    const existingRules = loadCategorizerRules(this.app);
    const allRules = [...existingRules.counterpartyRules, ...existingRules.paypalRules];
    const triage = tbcTriage(allTxs, allRules);

    this.tableBody.empty();

    for (const { counterparty, transactions: txGroup, amountEur: groupAmount } of triage.groups) {
      const tr = this.tableBody.insertRow();

      const cell = (text: string) => {
        const td = tr.createEl('td');
        td.setText(text);
        return td;
      };

      // Counterparty cell with TBC-state dot prefix — name links to its rule note
      const cpTd = tr.createEl('td', { cls: 'fl-clickable' });
      const dot = cpTd.createSpan({ cls: 'fl-txn-state fl-mr-1' });
      dot.setAttribute('data-state', 'tbc');
      cpTd.createSpan({ cls: 'fl-link-affordance', text: counterparty });
      cpTd.onclick = () => this.openCounterpartyNote(counterparty);

      cell(String(txGroup.length)).addClass('fl-num');

      const amount = formatMoneyAmount(groupAmount, flowCtxFromSign(groupAmount), this.getDisplay());
      const amountTd = tr.createEl('td', { cls: 'fl-money' });
      amountTd.addClass(`is-${amount.tone}`);
      amountTd.setText(amount.text);

      const actionTd = tr.createEl('td');
      const btn = actionTd.createEl('button', { text: t('tbc.action.classify'), cls: 'fl-fs-sm' });
      btn.onclick = () => {
        new CategorizerRuleModal(this.app, {
          counterparty,
          allTransactions: allTxs,
          onSuccess: async () => {
            const data = await this.accessor.loadData();
            data.rulesAddedSinceReimport++;
            data.rulesChangedAt = new Date().toISOString();
            await this.accessor.saveData(data);
            this.updateCounter(data.rulesAddedSinceReimport);
            // Re-run the triage: the counterparty now has a matching rule, so
            // filterTbcCounterpartiesWithoutRule drops it from the list right
            // away (no re-import needed to clear it from the view).
            await this.refresh();
          },
        }, this.getPaths).open();
      };
    }

    const data = await this.accessor.loadData();
    this.updateCounter(data.rulesAddedSinceReimport);
    this.footerEl.empty();
    this.footerEl.createSpan({
      text: t('tbc.footer.summary', triage.transactionCount, triage.groups.length),
    });
    const { totalEur } = triage;
    const totalFmt = formatMoneyAmount(totalEur, flowCtxFromSign(totalEur), this.getDisplay());
    const totalSpan = this.footerEl.createSpan({ cls: 'fl-money', text: totalFmt.text });
    totalSpan.addClass(`is-${totalFmt.tone}`);
  }
}
