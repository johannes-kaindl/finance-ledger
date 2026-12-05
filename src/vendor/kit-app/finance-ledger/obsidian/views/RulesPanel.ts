// vendored from obsidian-kit@0.127.0, src/apps/finance-ledger/obsidian/views/RulesPanel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Tab „Regeln“: Konflikte und unvollständige Regeln oben, dann die aktiven Regeln nach Konto mit Trefferzahl, veraltete Regeln und frühere Stände.
// Jede Änderung fragt vorher (die Dialoge bzw. `confirmAction`), läuft als ein Lauf (`categorizer-rules/ops`) und bietet danach den Neuaufbau an.
import { Component, Notice, Setting, type App } from 'obsidian';
import { confirmAction } from '../../../../kit-obsidian/confirm';
import { askChoice } from '../../../../kit-obsidian/choice-modal';
import { openNote } from '../../../../kit-obsidian/open-note';
import { watchFolder } from '../../../../kit-obsidian/watch-folder';
import { errorMessage } from '../../../../kit/error-message';
import { isInFolder } from '../../../../kit/folder-scope';
import { groupByAccount, ruleHits } from '../../core/rules/ruleView';
import type { RuleNote } from '../../core/import/rules';
import type { Transaction } from '../../core/parser/ledger';
import { loadCategorizerRules, scanRuleNotes, type CategorizerRule, type RuleNoteEntry } from '../categorizer-rules/loader';
import {
  archiveDeprecatedRules, deleteDeprecatedRules, mergeRules, renameAccountInRules, RuleRunError, type RuleRunResult,
} from '../categorizer-rules/ops';
import { listHistory, nothingToRestore, planRestore, restoreHistory, type HistoryEntry } from '../categorizer-rules/history';
import { resolveArchiveFolder, rulesChangedSinceRebuild } from '../categorizer-rules/state';
import { loadAccountSuggestions } from '../categorizer-rules/accountSuggestions';
import { CategorizerRuleModal } from '../ui/categorizerRuleModal';
import { askMergeTarget, mergeTargets } from '../ui/ruleMergeModal';
import { accountsInUse, askRename } from '../ui/renameAccountModal';
import { readJournal } from '../ledgerReads';
import { notConfiguredMessage, type ResolvedFinancePaths } from '../state/financePaths';
import type { PluginData } from '../types/plugin-data';
import { renderEmptyState, renderNotConfigured } from './emptyState';
import type { FinancePanel, HubNavigate } from './hub/panelTypes';
import { getLang, t } from '../../strings';

/** So viele frühere Stände zeigt der Tab. */
export const HISTORY_SHOWN = 10;
/** So viele Dateinamen nennt eine Rückfrage. */
const NAMES_SHOWN = 10;

export interface RulesAccessor {
  loadData: () => Promise<PluginData>;
  saveData: (data: PluginData) => Promise<void>;
}

export const toRuleNote = (r: CategorizerRule): RuleNote => ({
  pattern: r.pattern, patternType: r.patternType, ledgerAccount: r.ledgerAccount, priority: r.priority, tags: r.tags, aliases: r.aliases, sourceFile: r.path,
});

interface RulesModel {
  entries: RuleNoteEntry[];
  active: CategorizerRule[];
  conflicts: ReturnType<typeof loadCategorizerRules>['conflicts'];
  incomplete: RuleNoteEntry[];
  /** Veraltet und noch nicht im Archivordner. */
  deprecated: RuleNoteEntry[];
  transactions: Transaction[];
  journalRead: boolean;
  history: HistoryEntry[];
  data: PluginData;
  archiveFolder: string;
}

export class RulesPanel implements FinancePanel {
  readonly id = 'rules' as const;
  readonly label = t('panel.rules.label');
  readonly icon = 'list-checks';

  private container!: HTMLElement;
  private watcher: Component | null = null;
  private shown = false;
  private busy = false;
  private drawing = 0;
  private historyOpen = false;
  private historyAll = false;
  private shownRulePaths = new Set<string>();

  constructor(
    private readonly app: App,
    private readonly accessor: RulesAccessor,
    private readonly getPaths: () => ResolvedFinancePaths,
    private readonly navigate: HubNavigate,
    private readonly rebuild: () => Promise<void>,
  ) {}

  mount(container: HTMLElement): void {
    this.container = container;
    container.addClass('finance-plugin');
    container.addClass('fl-view');
  }

  async onShow(): Promise<void> {
    this.shown = true;
    this.watch();
    await this.render();
  }

  onHide(): void { this.shown = false; }

  destroy(): void {
    this.shown = false;
    this.watcher?.unload();
    this.watcher = null;
  }

  /** Der Cache liest eine geschriebene Notiz erst nach dem Schreiben; deshalb zeichnet der Tab bei seiner Meldung neu. */
  private watch(): void {
    if (this.watcher) return;
    this.watcher = new Component();
    this.watcher.load();
    watchFolder(this.app, this.watcher, { folder: '', root: true, extensions: ['md'], events: ['changed', 'delete', 'rename'] }, (changes) => {
      if (this.shown && !this.busy && changes.some((c) => this.concernsRules(c.path) || (c.oldPath !== undefined && this.concernsRules(c.oldPath)))) {
        void this.render();
      }
    });
  }

  /** Regeln liegen irgendwo im Vault; ein Tippen in einer anderen Notiz zeichnet den Tab nicht neu. */
  private concernsRules(path: string): boolean {
    if (this.shownRulePaths.has(path) || isInFolder(path, this.getPaths().rulesFolder)) return true;
    const file = this.app.vault.getFileByPath(path);
    return !!file && this.app.metadataCache.getFileCache(file)?.frontmatter?.['kategorie'] === 'categorizer-rule';
  }

  private async model(): Promise<RulesModel> {
    const paths = this.getPaths();
    const data = await this.accessor.loadData();
    const entries = scanRuleNotes(this.app);
    const loaded = loadCategorizerRules(this.app);
    const journal = await readJournal(this.app, paths.journal);
    const archiveFolder = resolveArchiveFolder(data.ruleArchiveFolder, paths);
    return {
      entries,
      active: [...loaded.counterpartyRules, ...loaded.paypalRules],
      conflicts: loaded.conflicts,
      incomplete: entries.filter(e => !e.deprecated && e.rule === null).sort((a, b) => a.path.localeCompare(b.path)),
      deprecated: entries.filter(e => e.deprecated && !isInFolder(e.path, archiveFolder)).sort((a, b) => a.path.localeCompare(b.path)),
      transactions: journal?.transactions ?? [],
      journalRead: journal !== null,
      history: await listHistory(this.app, paths.snapshotsFolder),
      data,
      archiveFolder,
    };
  }

  async render(): Promise<void> {
    const turn = ++this.drawing;
    if (!this.getPaths().isConfigured) {
      this.container.empty();
      renderNotConfigured(this.container, this.app, notConfiguredMessage());
      return;
    }
    let m: RulesModel;
    try {
      m = await this.model();
    } catch (error) {
      new Notice(t('rules.error', errorMessage(error)));
      return;
    }
    // Ein neuerer Anstrich läuft schon: dieser zeichnet nicht darüber.
    if (turn !== this.drawing) return;
    this.shownRulePaths = new Set(m.entries.map((e) => e.path));
    this.container.empty();
    this.drawHeader(m);
    if (rulesChangedSinceRebuild(m.data)) this.drawRebuildHint();
    const body = this.container.createDiv({ cls: 'fl-scroll fl-rules' });
    if (m.active.length === 0 && m.incomplete.length === 0 && m.deprecated.length === 0) {
      renderEmptyState(body, t('rules.empty'), { label: t('rules.empty.cta'), onClick: () => this.navigate('tbc') });
    }
    this.drawConflicts(body, m);
    this.drawIncomplete(body, m);
    this.drawRules(body, m);
    this.drawDeprecated(body, m);
    this.drawHistory(body, m);
  }

  private drawHeader(m: RulesModel): void {
    const header = this.container.createDiv({ cls: 'fl-view-header' });
    header.createSpan({ text: t('rules.title'), cls: 'fl-bold' });
    header.createSpan({ cls: 'fl-badge', text: String(m.active.length) });
    header.createDiv({ cls: 'fl-spacer' });
    const rename = header.createEl('button', { text: t('rules.action.rename'), cls: 'fl-fs-sm' });
    rename.disabled = accountsInUse(m.entries).length === 0;
    rename.onclick = () => { void this.renameAccount(); };
  }

  private drawRebuildHint(): void {
    const hint = this.container.createDiv({ cls: 'fl-banner fl-rebuild-hint' });
    hint.createSpan({ text: t('rules.rebuild.hint') });
    const button = hint.createEl('button', { text: t('rules.rebuild.button'), cls: 'mod-cta fl-fs-sm' });
    button.onclick = () => { void this.rebuild().then(() => this.render()); };
  }

  private openLink(row: Setting, path: string): void {
    row.nameEl.addClass('fl-link-affordance');
    row.nameEl.onclick = (event: MouseEvent) => { void openNote(this.app, path, { event }); };
  }

  private section(body: HTMLElement, title: string, cls: string): HTMLElement {
    const el = body.createDiv({ cls: `fl-rules-section ${cls}` });
    new Setting(el).setName(title).setHeading();
    return el;
  }

  private drawConflicts(body: HTMLElement, m: RulesModel): void {
    if (m.conflicts.length === 0) return;
    const el = this.section(body, t('rules.conflicts', m.conflicts.length), 'fl-rules-conflicts');
    for (const c of m.conflicts) {
      const row = new Setting(el).setName(c.pattern).setDesc(t('rules.conflict.desc', c.fileA, c.fileB));
      for (const name of [c.fileA, c.fileB]) {
        const path = m.active.find(r => r.noteFile === name)?.path;
        if (path) row.addButton(b => b.setButtonText(name).onClick(() => { void openNote(this.app, path); }));
      }
    }
  }

  private drawIncomplete(body: HTMLElement, m: RulesModel): void {
    if (m.incomplete.length === 0) return;
    const el = this.section(body, t('rules.incomplete', m.incomplete.length), 'fl-rules-incomplete');
    for (const entry of m.incomplete) {
      this.openLink(new Setting(el).setName(entry.name).setDesc(t('rules.incomplete.desc')), entry.path);
    }
  }

  private drawRules(body: HTMLElement, m: RulesModel): void {
    const notes = m.active.map(toRuleNote);
    const hits = ruleHits(notes, m.transactions);
    for (const group of groupByAccount(m.active)) {
      const el = this.section(body, `${group.account} (${group.rules.length})`, 'fl-rules-group');
      for (const rule of group.rules) {
        const parts = [
          m.journalRead ? t('rules.row.hits', hits.get(rule.path) ?? 0) : t('rules.row.noJournal'),
          t('rules.row.priority', rule.priority),
        ];
        if (rule.patternType === 'paypal-sub') parts.unshift('PayPal');
        if (rule.aliases.length > 0) parts.push(t('rules.row.aliases', rule.aliases.join(', ')));
        const row = new Setting(el).setName(rule.pattern).setDesc(parts.join(' · '));
        this.openLink(row, rule.path);
        row.addExtraButton(b => b.setIcon('pencil').setTooltip(t('rules.action.edit')).onClick(() => this.editRule(rule, m)));
        const canMerge = mergeTargets(toRuleNote(rule), notes).length > 0;
        row.addExtraButton(b => {
          b.setIcon('merge').setTooltip(canMerge ? t('rules.action.merge') : t('rules.merge.noTarget'));
          b.setDisabled(!canMerge).onClick(() => { void this.merge(rule, m); });
        });
      }
    }
  }

  private drawDeprecated(body: HTMLElement, m: RulesModel): void {
    if (m.deprecated.length === 0) return;
    const el = this.section(body, t('rules.deprecated', m.deprecated.length), 'fl-rules-deprecated');
    for (const entry of m.deprecated) {
      this.openLink(new Setting(el).setName(entry.name).setDesc(entry.ledgerAccount), entry.path);
    }
    const actions = el.createDiv({ cls: 'fl-row-actions fl-rules-actions' });
    actions.createEl('button', { text: t('rules.action.archiveAll') }).onclick = () => { void this.archiveDeprecated(); };
    actions.createEl('button', { text: t('rules.action.deleteAll'), cls: 'mod-warning' }).onclick = () => { void this.deleteDeprecated(); };
  }

  private drawHistory(body: HTMLElement, m: RulesModel): void {
    if (m.history.length === 0) return;
    const details = body.createEl('details', { cls: 'fl-rules-section fl-rules-history' });
    details.open = this.historyOpen;
    details.ontoggle = () => { this.historyOpen = details.open; };
    details.createEl('summary', { text: t('rules.history', m.history.length) });
    details.createEl('p', { cls: 'fl-muted fl-fs-sm', text: t('rules.history.desc') });
    const shown = this.historyAll ? m.history : m.history.slice(0, HISTORY_SHOWN);
    for (const entry of shown) {
      new Setting(details)
        .setName(historyTitle(entry))
        .setDesc(t('rules.history.row', new Date(entry.time).toLocaleString(getLang() === 'de' ? 'de-DE' : 'en'), entry.files))
        .addButton(b => b.setButtonText(t('rules.action.restore')).onClick(() => { void this.restore(entry); }));
    }
    // Alte Schnappschüsse sind die ältesten Einträge: ohne diesen Knopf rutschten sie nach zehn Läufen aus der Oberfläche.
    if (shown.length < m.history.length) {
      details.createEl('button', { text: t('rules.history.all', m.history.length) }).onclick = () => { this.historyAll = true; void this.render(); };
    }
  }

  // ── Aktionen (Tab und Befehle) ─────────────────────────────────────────

  editRule(rule: CategorizerRule, m: { transactions: Transaction[] }): void {
    new CategorizerRuleModal(this.app, {
      counterparty: rule.pattern,
      allTransactions: m.transactions,
      edit: rule,
      onSuccess: async () => { await this.noteChanged(); await this.render(); },
    }, this.getPaths).open();
  }

  private async merge(source: CategorizerRule, m: RulesModel): Promise<void> {
    const targetPath = await askMergeTarget(this.app, {
      source: toRuleNote(source), notes: m.active.map(toRuleNote), transactions: m.transactions,
      mode: m.data.mergeSourceMode, archiveFolder: m.archiveFolder,
    });
    if (targetPath === null) return;
    await this.perform(
      () => mergeRules(this.app, { sourcePath: source.path, targetPath, mode: m.data.mergeSourceMode, archiveFolder: m.archiveFolder }),
      () => t('rules.done.merge', source.pattern),
    );
  }

  async renameAccount(): Promise<void> {
    if (!this.ready()) return;
    const paths = this.getPaths();
    const entries = scanRuleNotes(this.app);
    if (accountsInUse(entries).length === 0) { new Notice(t('rules.empty')); return; }
    const suggestions = await loadAccountSuggestions(this.app, '', paths.accounts).then(r => r.accounts).catch(() => []);
    const choice = await askRename(this.app, { rules: entries, suggestions });
    if (!choice) return;
    const candidates = entries.filter(e => e.ledgerAccount === choice.from).map(e => e.path);
    await this.perform(
      () => renameAccountInRules(this.app, candidates, choice.from, choice.to),
      res => t('rules.done.rename', res.changed.length),
    );
  }

  async archiveDeprecated(): Promise<void> {
    if (!this.ready()) return;
    const m = await this.model();
    if (m.deprecated.length === 0) { new Notice(t('rules.deprecated.none')); return; }
    const ok = await confirmAction(this.app, {
      title: t('rules.archive.title', m.deprecated.length),
      message: [t('rules.archive.message', m.archiveFolder), names(m.deprecated.map(e => e.name))],
      confirmLabel: t('rules.action.archiveAll'), cancelLabel: t('common.cancel'), warning: false,
    });
    if (!ok) return;
    await this.perform(
      () => archiveDeprecatedRules(this.app, m.deprecated.map(e => e.path), m.archiveFolder),
      res => t('rules.done.archive', res.changed.length),
    );
  }

  async deleteDeprecated(): Promise<void> {
    if (!this.ready()) return;
    const m = await this.model();
    if (m.deprecated.length === 0) { new Notice(t('rules.deprecated.none')); return; }
    const ok = await confirmAction(this.app, {
      title: t('rules.delete.title', m.deprecated.length),
      message: [t('rules.delete.message'), names(m.deprecated.map(e => e.name))],
      confirmLabel: t('rules.action.deleteAll'), cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    await this.perform(
      () => deleteDeprecatedRules(this.app, m.deprecated.map(e => e.path)),
      res => t('rules.done.delete', res.changed.length),
    );
  }

  /** Der Befehl „Stand vor der letzten Änderung“: der neueste Lauf, an dem noch etwas zurückzuholen ist. */
  async restoreLast(): Promise<void> {
    if (!this.ready()) return;
    for (const entry of await listHistory(this.app, this.getPaths().snapshotsFolder)) {
      if (entry.legacy || nothingToRestore(await planRestore(this.app, entry))) continue;
      await this.restore(entry);
      return;
    }
    new Notice(t('rules.restore.nothing'));
  }

  async restore(entry: HistoryEntry): Promise<void> {
    let plan;
    try {
      plan = await planRestore(this.app, entry);
    } catch (error) {
      new Notice(t('rules.error', errorMessage(error)));
      return;
    }
    if (nothingToRestore(plan)) { new Notice(t('rules.restore.nothing')); return; }
    const message = [t('rules.restore.message', historyTitle(entry), plan.clean.length + plan.changed.length)];
    if (entry.legacy) message.push(t('rules.restore.legacy'));
    if (plan.blocked.length > 0) message.push(t('rules.restore.blocked', names(plan.blocked)));
    let force = false;
    if (plan.changed.length === 0) {
      const ok = await confirmAction(this.app, {
        title: t('rules.restore.title'), message, confirmLabel: t('rules.action.restoreNow'), cancelLabel: t('common.cancel'), warning: false,
      });
      if (!ok) return;
    } else {
      message.push(t('rules.restore.changed', plan.changed.length, names(plan.changed)));
      const choice = await askChoice<'clean' | 'all'>(this.app, {
        title: t('rules.restore.title'),
        message,
        cancelLabel: t('common.cancel'),
        options: [
          ...(plan.clean.length > 0 ? [{ value: 'clean' as const, label: t('rules.restore.onlyClean', plan.clean.length) }] : []),
          { value: 'all' as const, label: t('rules.restore.all') },
        ],
      });
      if (choice === null) return;
      force = choice === 'all';
    }
    await this.perform(
      async () => {
        const res = await restoreHistory(this.app, entry, { force });
        return { runId: res.safetyRunId, changed: res.restored, skipped: res.left };
      },
      res => t('rules.done.restore', res.changed.length, res.skipped.length),
    );
  }

  private ready(): boolean {
    if (this.getPaths().isConfigured) return true;
    new Notice(notConfiguredMessage());
    return false;
  }

  private async noteChanged(): Promise<void> {
    const data = await this.accessor.loadData();
    data.rulesChangedAt = new Date().toISOString();
    await this.accessor.saveData(data);
  }

  /** Ein Lauf zur Zeit; danach Meldung, Hinweis zum Neuaufbau und neuer Anstrich — auch wenn der Lauf mittendrin scheiterte. */
  private async perform(run: () => Promise<RuleRunResult>, done: (res: RuleRunResult) => string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const res = await run();
      if (res.changed.length > 0) await this.noteChanged();
      new Notice(done(res));
    } catch (error) {
      if (error instanceof RuleRunError && error.changed.length > 0) {
        await this.noteChanged();
        new Notice(t('rules.error.partial', errorMessage(error), error.changed.length), 15_000);
      } else {
        new Notice(t('rules.error', errorMessage(error)), 10_000);
      }
    } finally {
      this.busy = false;
      if (this.container) await this.render();
    }
  }
}

function names(list: readonly string[]): string {
  const shown = list.slice(0, NAMES_SHOWN).join(', ');
  return list.length > NAMES_SHOWN ? `${shown} …` : shown;
}

export function historyTitle(entry: HistoryEntry): string {
  if (entry.legacy) return t('rules.history.legacy', entry.label);
  return `${t(`rules.history.kind.${entry.kind ?? 'edit'}`)}: ${entry.label}`;
}
