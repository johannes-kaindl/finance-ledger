// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/ui/renameAccountModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein Konto in allen Regeln umbenennen: altes und neues Konto, Vorschau der Anzahl, Rückfrage.
import { Modal, Setting, type App } from 'obsidian';
import { confirmAction } from '../../../../kit-obsidian/confirm';
import { renameImpact } from '../../core/rules/ruleView';
import { t } from '../../strings';

export interface RenameChoiceParams {
  rules: { ledgerAccount: string; deprecated: boolean }[];
  /** Vorschläge für das neue Konto. */
  suggestions: string[];
  /** Vorgewähltes Konto. */
  from?: string;
}

export interface RenameChoice {
  from: string;
  to: string;
}

export const accountsInUse = (rules: readonly { ledgerAccount: string }[]): string[] =>
  [...new Set(rules.map(r => r.ledgerAccount).filter(a => a !== ''))].sort((a, b) => a.localeCompare(b));

export function renameLines(rules: RenameChoiceParams['rules'], from: string, to: string): string[] {
  const impact = renameImpact(rules, from);
  const lines = [t('rules.rename.preview', impact.active + impact.deprecated, from, to || '…')];
  if (impact.deprecated > 0) lines.push(t('rules.rename.deprecated', impact.deprecated));
  if (impact.subAccounts > 0) lines.push(t('rules.rename.subAccounts', impact.subAccounts));
  return lines;
}

class RenameAccountModal extends Modal {
  private from: string;
  private to = '';
  private done: ((choice: RenameChoice | null) => void) | null;
  private previewEl!: HTMLElement;
  private goEl!: HTMLButtonElement;

  constructor(app: App, private readonly params: RenameChoiceParams, done: (choice: RenameChoice | null) => void) {
    super(app);
    this.done = done;
    this.from = params.from ?? accountsInUse(params.rules)[0] ?? '';
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.titleEl.setText(t('rules.rename.title'));
    new Setting(contentEl).setName(t('rules.rename.from')).addDropdown(dd => {
      for (const account of accountsInUse(this.params.rules)) dd.addOption(account, account);
      dd.setValue(this.from);
      dd.onChange(value => { this.from = value; this.draw(); });
    });
    const listId = `fl-rename-accounts-${Date.now()}`;
    new Setting(contentEl).setName(t('rules.rename.to')).addText(text => {
      text.setPlaceholder(t('modal.categorizerRule.account.placeholder'));
      text.inputEl.setAttribute('list', listId);
      text.onChange(value => { this.to = value.trim(); this.draw(); });
    });
    const datalist = contentEl.createEl('datalist');
    datalist.id = listId;
    for (const account of this.params.suggestions) datalist.createEl('option').value = account;
    this.previewEl = contentEl.createDiv({ cls: 'fl-surface' });
    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    buttons.createEl('button', { text: t('common.cancel') }).onclick = () => this.close();
    this.goEl = buttons.createEl('button', { text: t('rules.rename.go'), cls: 'mod-cta' });
    this.goEl.onclick = () => { void this.ask(); };
    this.draw();
  }

  private draw(): void {
    this.previewEl.empty();
    for (const line of renameLines(this.params.rules, this.from, this.to)) this.previewEl.createEl('p', { text: line });
    this.goEl.disabled = this.to === '' || this.to === this.from;
  }

  /** Die Rückfrage; ein Abbruch lässt den Dialog offen und schreibt nichts. */
  async ask(): Promise<void> {
    if (this.to === '' || this.to === this.from) return;
    const ok = await confirmAction(this.app, {
      title: t('rules.rename.confirmTitle'),
      message: renameLines(this.params.rules, this.from, this.to),
      confirmLabel: t('rules.rename.confirm'),
      cancelLabel: t('common.cancel'),
      warning: false,
    });
    if (ok) this.finish({ from: this.from, to: this.to });
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(value: RenameChoice | null): void {
    const done = this.done;
    if (!done) return;
    this.done = null;
    done(value);
    this.close();
  }
}

export function askRename(app: App, params: RenameChoiceParams): Promise<RenameChoice | null> {
  return new Promise(resolve => { new RenameAccountModal(app, params, resolve).open(); });
}
