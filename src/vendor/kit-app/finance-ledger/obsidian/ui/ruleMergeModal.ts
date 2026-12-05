// vendored from obsidian-kit@0.131.0, src/apps/finance-ledger/obsidian/ui/ruleMergeModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ziel für das Zusammenführen wählen, mit Vorschau am Journal; geschrieben wird erst nach der Rückfrage.
import { Modal, Setting, type App } from 'obsidian';
import { confirmAction } from '../../../../kit-obsidian/confirm';
import { mergeImpact, type MergeImpact } from '../../core/rules/ruleView';
import type { RuleNote } from '../../core/import/rules';
import type { Transaction } from '../../core/parser/ledger';
import type { MergeSourceMode } from '../categorizer-rules/ops';
import { t } from '../../strings';

/** Zeigt höchstens so viele Buchungen, die auf ein drittes Konto geraten. */
const MAX_ELSEWHERE = 3;

export interface MergeChoiceParams {
  source: RuleNote;
  /** Alle aktiven Regeln, die Quelle eingeschlossen. */
  notes: RuleNote[];
  transactions: Transaction[];
  mode: MergeSourceMode;
  archiveFolder: string;
}

export const mergeTargets = (source: RuleNote, notes: readonly RuleNote[]): RuleNote[] =>
  notes.filter(n => n.sourceFile !== source.sourceFile && n.patternType === source.patternType)
    .sort((a, b) => a.pattern.localeCompare(b.pattern));

export function modeText(mode: MergeSourceMode, archiveFolder: string): string {
  if (mode === 'delete') return t('rules.merge.mode.delete');
  if (mode === 'archive') return t('rules.merge.mode.archive', archiveFolder);
  return t('rules.merge.mode.deprecate');
}

export function impactLines(impact: MergeImpact, target: RuleNote): string[] {
  const lines = [t('rules.merge.impact', impact.sourceHits, impact.sameAccount, impact.toTarget, target.ledgerAccount)];
  if (impact.elsewhere.length > 0) {
    const examples = impact.elsewhere.slice(0, MAX_ELSEWHERE)
      .map(e => `${e.counterparty}: ${e.before ?? t('rules.unmatched')} → ${e.after ?? t('rules.unmatched')}`).join('; ');
    lines.push(t('rules.merge.elsewhere', impact.elsewhere.length, examples));
  }
  if (impact.lostTags.length > 0) lines.push(t('rules.merge.lostTags', impact.lostTags.join(', ')));
  return lines;
}

class RuleMergeModal extends Modal {
  private target: RuleNote | null;
  private done: ((target: string | null) => void) | null;
  private previewEl!: HTMLElement;

  constructor(app: App, private readonly params: MergeChoiceParams, done: (target: string | null) => void) {
    super(app);
    this.done = done;
    this.target = mergeTargets(params.source, params.notes)[0] ?? null;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.titleEl.setText(t('rules.merge.title', this.params.source.pattern));
    const targets = mergeTargets(this.params.source, this.params.notes);
    new Setting(contentEl)
      .setName(t('rules.merge.target'))
      .setDesc(t('rules.merge.targetDesc'))
      .addDropdown(dd => {
        for (const n of targets) dd.addOption(n.sourceFile, `${n.pattern} → ${n.ledgerAccount}`);
        dd.setValue(this.target?.sourceFile ?? '');
        dd.onChange(value => {
          this.target = targets.find(n => n.sourceFile === value) ?? null;
          this.drawPreview();
        });
      });
    this.previewEl = contentEl.createDiv({ cls: 'fl-surface' });
    this.drawPreview();
    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    buttons.createEl('button', { text: t('common.cancel') }).onclick = () => this.close();
    const go = buttons.createEl('button', { text: t('rules.merge.go'), cls: 'mod-cta' });
    go.disabled = this.target === null;
    go.onclick = () => { void this.ask(); };
  }

  private lines(): string[] {
    const target = this.target;
    if (!target) return [t('rules.merge.noTarget')];
    const { source, notes, transactions, mode, archiveFolder } = this.params;
    return [...impactLines(mergeImpact(notes, source.sourceFile, target.sourceFile, transactions), target), modeText(mode, archiveFolder)];
  }

  private drawPreview(): void {
    this.previewEl.empty();
    for (const line of this.lines()) this.previewEl.createEl('p', { text: line });
  }

  /** Die Rückfrage; ein Abbruch lässt den Dialog offen und schreibt nichts. */
  async ask(): Promise<void> {
    const target = this.target;
    if (!target) return;
    const ok = await confirmAction(this.app, {
      title: t('rules.merge.confirmTitle', this.params.source.pattern, target.pattern),
      message: this.lines(),
      confirmLabel: t('rules.merge.confirm'),
      cancelLabel: t('common.cancel'),
      warning: this.params.mode === 'delete',
    });
    if (ok) this.finish(target.sourceFile);
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(value: string | null): void {
    const done = this.done;
    if (!done) return;
    this.done = null;
    done(value);
    this.close();
  }
}

/** Liefert den Pfad des Ziels nach bestätigter Rückfrage, sonst `null`. */
export function askMergeTarget(app: App, params: MergeChoiceParams): Promise<string | null> {
  return new Promise(resolve => { new RuleMergeModal(app, params, resolve).open(); });
}
