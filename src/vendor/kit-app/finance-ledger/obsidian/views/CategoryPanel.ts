// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/views/CategoryPanel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, setIcon } from 'obsidian';
import type { Transaction } from '../../core/parser/ledger';
import { readJournal } from '../ledgerReads';
import { renderDiagnosticsBanner } from './diagnosticsBanner';
import type { CategoryNode } from '../../core/aggregator/category';
import { systemClock, type ClockPort } from '../../core/config/context';
import { DATE_PRESETS, presetRange, transactionsInRange, type DatePreset, type DateRange } from '../../core/views/dateRange';
import { saveState } from '../state/filterState';
import { buildAccountFilter, categoryTree, formatMoneyAmount, moneyCtx, type CategoryKind, type MoneyDisplay } from '../../core/views/helpers';
import { notConfiguredMessage, type ResolvedFinancePaths } from '../state/financePaths';
import type { FinancePanel, HubNavigate } from './hub/panelTypes';
import { t } from '../../strings';
import { renderNotConfigured, renderNoJournal } from './emptyState';
import { loadKontenplan } from './kontenplan';
import { KEIN_KONTENPLAN, type Kontenplan } from '../../core/accounts/kontoTyp';
import { makeActivatable } from '../../../../kit-obsidian/activatable';

type PrefixMode = 'Ausgaben' | 'Einnahmen' | 'Alle';

interface CategoryRowRef {
  tr: HTMLTableRowElement;
  expanded: boolean;
  parent: CategoryRowRef | null;
  toggle: HTMLElement | null;
}

export class CategoryPanel implements FinancePanel {
  readonly id = 'category' as const;
  readonly label = t('panel.category.label');
  readonly icon = 'badge-euro';

  private container!: HTMLElement;
  private prefixMode: PrefixMode = 'Ausgaben';
  private plan: Kontenplan = KEIN_KONTENPLAN;
  private allTransactions: Transaction[] = [];
  /** Zeitrahmen der Ansicht; bleibt über Tab-Wechsel erhalten, nicht über einen Neustart. */
  private range: DateRange = { from: '', to: '' };
  private treeContainer!: HTMLElement;

  constructor(
    private readonly app: App,
    private readonly getPaths: () => ResolvedFinancePaths,
    private readonly navigate: HubNavigate,
    private readonly getDisplay: () => MoneyDisplay,
    private readonly clock: ClockPort = systemClock(),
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

    const journal = await readJournal(this.app, paths.journal);
    if (!journal) {
      renderNoJournal(container, this.app, t('category.noJournal', paths.journal));
      return;
    }

    this.plan = await loadKontenplan(this.app, paths.accounts);
    const { transactions, diagnostics } = journal;
    this.allTransactions = transactions;
    renderDiagnosticsBanner(container, diagnostics);
    this.buildTopBar(container);
    this.treeContainer = container.createDiv({ cls: 'fl-scroll' });
    this.rerender();
  }

  // ── Top bar ────────────────────────────────────────────────────────────────

  private buildTopBar(container: HTMLElement): void {
    const bar = container.createDiv({ cls: 'fl-toolbar' });

    const modeLabels: Record<PrefixMode, string> = {
      Ausgaben: t('category.mode.expenses'),
      Einnahmen: t('category.mode.income'),
      Alle: t('category.mode.all'),
    };

    // Zustands-Knöpfe (UI-STANDARD §8): `aria-pressed` für Screenreader, `is-active` samt Schriftgewicht für
    // alle anderen — der Zustand steht nicht nur in der Farbe.
    const buttons = new Map<PrefixMode, HTMLElement>();
    const markActive = (): void => {
      for (const [m, b] of buttons) {
        b.setAttribute('aria-pressed', m === this.prefixMode ? 'true' : 'false');
        b.toggleClass('is-active', m === this.prefixMode);
      }
    };
    for (const mode of ['Ausgaben', 'Einnahmen', 'Alle'] as PrefixMode[]) {
      const btn = bar.createEl('button', { text: modeLabels[mode], cls: 'fl-fs-sm' });
      buttons.set(mode, btn);
      btn.onclick = () => {
        this.prefixMode = mode;
        markActive();
        this.rerender();
      };
    }
    markActive();

    this.buildRangeControls(container);
  }

  /** Zeitrahmen: Voreinstellung (Monat, Quartal, Jahr …) plus zwei freie Datumsfelder. Ohne Zeitrahmen
   *  ist „Volumen“ eine Summe über alle Jahre und sagt wenig; mit ihm zählt jede Zahl dieselben Buchungen
   *  wie der Ledger-Filter mit denselben Grenzen. */
  private buildRangeControls(container: HTMLElement): void {
    const bar = container.createDiv({ cls: 'fl-toolbar fl-range-bar' });

    const presetWrap = bar.createDiv();
    presetWrap.createEl('label', { text: t('category.range.label'), cls: 'fl-filter-label' });
    const select = presetWrap.createEl('select', { cls: 'fl-filter-select' });
    for (const p of DATE_PRESETS) select.createEl('option', { text: t(`category.range.${p}`), attr: { value: p } });
    select.createEl('option', { text: t('category.range.custom'), attr: { value: 'custom' } });

    const mkDate = (label: string, key: keyof DateRange): HTMLInputElement => {
      const wrap = bar.createDiv();
      wrap.createEl('label', { text: label, cls: 'fl-filter-label' });
      const inp = wrap.createEl('input', { type: 'date', cls: 'fl-filter-input' });
      inp.value = this.range[key];
      inp.oninput = () => {
        this.range = { ...this.range, [key]: inp.value };
        select.value = this.matchingPreset() ?? 'custom';
        this.rerender();
      };
      return inp;
    };
    const from = mkDate(t('ledger.filter.from'), 'from');
    const to = mkDate(t('ledger.filter.to'), 'to');

    select.value = this.matchingPreset() ?? 'custom';
    select.onchange = () => {
      if (select.value === 'custom') return;
      this.range = presetRange(select.value as DatePreset, this.clock.today());
      from.value = this.range.from;
      to.value = this.range.to;
      this.rerender();
    };
  }

  /** Das Preset, das den Zeitrahmen gerade genau beschreibt — damit die Auswahl nach einem Tippen in die
   *  Datumsfelder nicht ein Preset behauptet, das nicht mehr gilt. */
  private matchingPreset(): DatePreset | null {
    const today = this.clock.today();
    return DATE_PRESETS.find((p) => {
      const r = presetRange(p, today);
      return r.from === this.range.from && r.to === this.range.to;
    }) ?? null;
  }

  // ── Re-render ──────────────────────────────────────────────────────────────

  private rerender(): void {
    const kind: CategoryKind =
      this.prefixMode === 'Ausgaben' ? 'expense'
      : this.prefixMode === 'Einnahmen' ? 'income'
      : 'all';

    const nodes = categoryTree(transactionsInRange(this.allTransactions, this.range), this.plan, kind);
    this.treeContainer.empty();

    const table = this.treeContainer.createEl('table', { cls: 'fl-table' });

    const thead = table.createTHead();
    const htr = thead.insertRow();
    const cols: ReadonlyArray<{ labelKey: string; align: 'left' | 'right' }> = [
      { labelKey: 'category.col.category', align: 'left' },
      { labelKey: 'category.col.volume', align: 'right' },
      { labelKey: 'category.col.postings', align: 'right' },
      { labelKey: 'category.col.share', align: 'right' },
    ];
    for (const { labelKey, align } of cols) {
      const th = htr.createEl('th', { text: t(labelKey) });
      th.toggleClass('fl-num', align === 'right');
    }

    const tbody = table.createTBody();
    const rowRefs: CategoryRowRef[] = [];
    this.buildRows(tbody, nodes, 0, null, this.prefixMode === 'Alle', rowRefs);

    // A row is visible iff every one of its ancestors is expanded. This keeps
    // nested subtrees collapsed independently and avoids the flat "toggle all
    // descendants" bug (first-click no-op + grandchildren leaking open).
    const applyVisibility = (): void => {
      for (const r of rowRefs) {
        let visible = true;
        for (let p = r.parent; p; p = p.parent) {
          if (!p.expanded) { visible = false; break; }
        }
        r.tr.toggleClass('fl-hidden', !visible);
      }
    };

    for (const ref of rowRefs) {
      const toggle = ref.toggle;
      if (!toggle) continue;
      toggle.setAttribute('aria-expanded', 'false');
      makeActivatable(toggle, (e) => {
        e.stopPropagation();
        ref.expanded = !ref.expanded;
        toggle.setAttribute('aria-expanded', String(ref.expanded));
        setIcon(toggle, ref.expanded ? 'chevron-down' : 'chevron-right');
        applyVisibility();
      });
    }
    applyVisibility();

    if (nodes.length === 0) {
      tbody.insertRow().createEl('td', { text: t('category.noData') }).setAttribute('colspan', '4');
    }
  }

  private buildRows(
    tbody: HTMLTableSectionElement,
    nodes: CategoryNode[],
    depth: number,
    parent: CategoryRowRef | null,
    hideTopPct: boolean,
    out: CategoryRowRef[],
  ): void {
    for (const node of nodes) {
      const hasChildren = (node.children?.length ?? 0) > 0;
      const tr = tbody.insertRow();

      // Category cell: indent by depth (via --fl-indent) + caret (or spacer for leaves)
      const nameTd = tr.createEl('td');
      nameTd.addClass('fl-tree-cell');
      nameTd.style.setProperty('--fl-indent', `${8 + depth * 18}px`);

      let toggle: HTMLElement | null = null;
      if (hasChildren) {
        toggle = nameTd.createSpan({ cls: 'fl-caret' });
        // Das Symbol trägt keinen Text; der Name ist der Konto-Name daneben.
        toggle.setAttribute('aria-label', node.account);
        setIcon(toggle, 'chevron-right');
      } else {
        nameTd.createSpan({ cls: 'fl-caret-spacer' });
      }

      const namePart = nameTd.createSpan({ text: this.shortName(node.account, depth), cls: 'fl-link-affordance' });
      makeActivatable(namePart, () => this.navigateToFilter(node.account));

      const amt = formatMoneyAmount(node.totalEur, moneyCtx(node.account, this.plan), this.getDisplay());
      const amtTd = tr.createEl('td', { text: amt.text, cls: 'fl-money fl-num' });
      amtTd.addClass(`is-${amt.tone}`);

      tr.createEl('td', { text: String(node.postingCount), cls: 'fl-num' });

      const pctText = (hideTopPct && depth === 0) ? '—' : `${Math.abs(node.percentOfTotal).toFixed(1)} %`;
      tr.createEl('td', { text: pctText, cls: 'fl-num' });

      const ref: CategoryRowRef = { tr, expanded: false, parent, toggle };
      out.push(ref);

      if (hasChildren && node.children) {
        this.buildRows(tbody, node.children, depth + 1, ref, hideTopPct, out);
      }
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private shortName(account: string, depth: number): string {
    const parts = account.split(':');
    return parts[depth] ?? parts[parts.length - 1] ?? '';
  }

  private navigateToFilter(account: string): void {
    // Fresh account-only filter — must NOT inherit invisible kategorie/empfaenger
    // deep-link filters, which would AND with the account and blank the ledger.
    // Der Zeitrahmen der Ansicht reist mit: sonst zählt der Ledger andere Buchungen als die Zahl, auf die man klickte.
    saveState({ ...buildAccountFilter(account), dateFrom: this.range.from, dateTo: this.range.to });
    // The filter travels through the (vault-scoped) localStorage channel; the
    // ledger panel reads it in onShow(). Just switch tabs.
    this.navigate('ledger');
  }
}
