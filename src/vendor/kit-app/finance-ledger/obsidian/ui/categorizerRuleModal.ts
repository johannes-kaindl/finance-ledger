// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/ui/categorizerRuleModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Modal, Notice, Setting, setIcon } from 'obsidian';
import type { Transaction } from '../../core/parser/ledger';
import { loadCategorizerRules, toRuleNote, type CategorizerRule } from '../categorizer-rules/loader';
import { editRule, RuleRunError, type RuleChanges } from '../categorizer-rules/ops';
import { accountChanges } from '../../core/rules/ruleView';
import { confirmAction } from '../../../../kit-obsidian/confirm';
import { checkRulePattern } from '../categorizer-rules/check';
import { createCategorizerRule } from '../categorizer-rules/writer';
import { loadAccountSuggestions } from '../categorizer-rules/accountSuggestions';
import type { ResolvedFinancePaths } from '../state/financePaths';
import { t, tPlural } from '../../strings';
import { splitList } from '../../../../kit/split-list';
import { openNote } from '../../../../kit-obsidian/open-note';
import { errorMessage } from '../../../../kit/error-message';
import { makeActivatable } from '../../../../kit-obsidian/activatable';

export interface RuleModalParams {
  counterparty: string;
  allTransactions: Transaction[];
  onSuccess: () => Promise<void>;
  /** Gesetzt: Bearbeiten-Modus für diese Regel statt Anlegen. */
  edit?: CategorizerRule;
}

export class CategorizerRuleModal extends Modal {
  private readonly params: RuleModalParams;

  constructor(app: App, params: RuleModalParams, private readonly getPaths: () => ResolvedFinancePaths) {
    super(app);
    this.params = params;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    const edit = this.params.edit;
    const editedFm: Record<string, unknown> | undefined = edit ? this.frontmatterOf(edit.path) : undefined;
    contentEl.createEl('h3', { text: t(edit ? 'modal.categorizerRule.editTitle' : 'modal.categorizerRule.title') });

    // Pattern input
    let patternInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.pattern.name'))
      .setDesc(t('modal.categorizerRule.pattern.desc'))
      .addText(text => {
        text.setValue(edit ? edit.pattern : this.params.counterparty.toLowerCase());
        patternInput = text.inputEl;
      });

    // Pattern-Type dropdown
    let typeSelect!: HTMLSelectElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.patternType.name'))
      .addDropdown(dd => {
        dd.addOption('substring', t('modal.categorizerRule.patternType.substring'))
          .addOption('paypal-sub', t('modal.categorizerRule.patternType.paypalSub'))
          .setValue(edit?.patternType ?? 'substring');
        typeSelect = dd.selectEl;
      });

    // Account input with type-ahead datalist
    const datalistId = `cat-rule-account-suggestions-${Date.now()}`;
    let accountInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.account.name'))
      .setDesc(t('modal.categorizerRule.account.desc'))
      .addText(text => {
        text.setPlaceholder(t('modal.categorizerRule.account.placeholder'));
        text.inputEl.setAttribute('list', datalistId);
        if (edit) text.setValue(edit.ledgerAccount);
        accountInput = text.inputEl;
      });
    const datalist = contentEl.createEl('datalist');
    datalist.id = datalistId;

    const basePath = (this.app.vault.adapter as { basePath?: string }).basePath ?? '';
    loadAccountSuggestions(this.app, basePath, this.getPaths().accounts)
      .then(({ accounts }) => {
        for (const account of accounts) {
          datalist.createEl('option').value = account;
        }
      })
      .catch(() => {
        new Notice(t('notice.accountSuggestionsFailed'));
      });

    // Tags input
    let tagsInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.tags.name'))
      .setDesc(t('modal.categorizerRule.tags.desc'))
      .addText(text => { if (edit) text.setValue(edit.tags.join(', ')); tagsInput = text.inputEl; });

    // Aliases input
    let aliasesInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.aliases.name'))
      .setDesc(t('modal.categorizerRule.aliases.desc'))
      .addText(text => { if (edit) text.setValue(edit.aliases.join(', ')); aliasesInput = text.inputEl; });

    // Notes input
    let notesInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.note.name'))
      .setDesc(t('modal.categorizerRule.note.desc'))
      .addText(text => {
        const note = editedFm?.['notes'];
        if (typeof note === 'string') text.setValue(note);
        notesInput = text.inputEl;
      });

    // Priorität: nur beim Bearbeiten; beim Anlegen wählt der Writer den nächsten freien Platz.
    let priorityInput: HTMLInputElement | null = null;
    if (edit) {
      new Setting(contentEl)
        .setName(t('modal.categorizerRule.priority.name'))
        .setDesc(t('modal.categorizerRule.priority.desc'))
        .addText(text => {
          text.setValue(String(edit.priority));
          text.inputEl.type = 'number';
          priorityInput = text.inputEl;
        });
    }

    // Live preview section
    const preview = contentEl.createDiv({ cls: 'fl-surface' });

    const conflictEl = preview.createDiv();
    const matchEl = preview.createDiv();
    const slugEl = preview.createDiv();

    // Buttons declared before updatePreview so the closure can disable btnSave
    const btnRow = contentEl.createDiv({ cls: 'fl-row-actions' });

    const btnSave = btnRow.createEl('button', { text: t(edit ? 'modal.categorizerRule.saveChanges' : 'modal.categorizerRule.saveRule'), cls: 'fl-grow mod-cta' });

    const updatePreview = () => {
      const pattern = patternInput.value.trim();
      if (!pattern) {
        conflictEl.setText('');
        matchEl.setText('');
        slugEl.setText('');
        btnSave.disabled = false;
        return;
      }

      const {
        slug: effectiveSlug, noteExists: slugFileExists, patternTaken: hasPatternConflict, openMatches: tbcMatches, classifiedMatches: nonTbcMatches,
      } = checkRulePattern(
        pattern,
        typeSelect.value as 'substring' | 'paypal-sub',
        this.params.allTransactions,
        this.otherRules(),
        // `getAbstractFileByPath`: Belegungsprobe, auch ein Ordner belegt den Namen (`getFileByPath` sähe ihn nicht).
        slug => !edit && !!this.app.vault.getAbstractFileByPath(`${this.getPaths().rulesFolder}/${slug}.md`),
      );

      slugEl.toggleClass('fl-error', slugFileExists);
      slugEl.empty();
      if (slugFileExists) {
        setIcon(slugEl.createSpan({ cls: 'fl-inline-icon' }), 'alert-triangle');
        slugEl.createSpan({ text: t('modal.categorizerRule.slugExists', `${effectiveSlug}.md`) });
        const openLink = slugEl.createSpan({ cls: 'fl-link-affordance', text: t('modal.categorizerRule.openExisting') });
        makeActivatable(openLink, (e) => {
          void openNote(this.app, `${this.getPaths().rulesFolder}/${effectiveSlug}.md`, { event: e });
          this.close();
        }, { role: 'link' });
      } else {
        slugEl.setText(edit ? t('modal.categorizerRule.file', edit.noteFile) : t('modal.categorizerRule.slug', effectiveSlug));
      }

      matchEl.empty();
      matchEl.createSpan({ text: tPlural('modal.categorizerRule.matches', tbcMatches) });
      if (nonTbcMatches > 0) {
        setIcon(matchEl.createSpan({ cls: 'fl-inline-icon fl-warning' }), 'alert-triangle');
        matchEl.createSpan({ cls: 'fl-warning', text: t('modal.categorizerRule.reclassified', nonTbcMatches) });
      }

      conflictEl.toggleClass('fl-error', hasPatternConflict);
      conflictEl.toggleClass('fl-success', !hasPatternConflict);
      conflictEl.empty();
      if (hasPatternConflict) {
        setIcon(conflictEl.createSpan({ cls: 'fl-inline-icon' }), 'alert-triangle');
        conflictEl.createSpan({ text: t('modal.categorizerRule.patternConflict') });
      } else {
        setIcon(conflictEl.createSpan({ cls: 'fl-inline-icon' }), 'check');
        conflictEl.createSpan({ text: t('modal.categorizerRule.noCollision') });
      }

      // Beim Bearbeiten sperrt nur ein NEU vergebenes Muster: einen bestehenden Konflikt will man gerade lösen können (etwa über die Priorität).
      btnSave.disabled = slugFileExists || (hasPatternConflict && pattern !== edit?.pattern);
    };

    typeSelect.onchange = updatePreview;
    patternInput.oninput = updatePreview;
    updatePreview();
    btnSave.onclick = async () => {
      const pattern = patternInput.value.trim();
      const ledgerAccount = accountInput.value.trim();

      if (!pattern || !ledgerAccount) {
        new Notice(t('notice.rulePatternRequired'));
        return;
      }

      const patternType = typeSelect.value as 'substring' | 'paypal-sub';
      const tags = splitList(tagsInput.value);
      const aliases = splitList(aliasesInput.value);

      if (edit) {
        // Ein geleertes Feld ist keine 0.
        const typed = (priorityInput)?.value ?? String(edit.priority);
        const priority = typed.trim() === '' ? Number.NaN : Number(typed);
        if (!Number.isFinite(priority)) {
          new Notice(t('notice.rulePriorityInvalid'));
          return;
        }
        // Nur was der Nutzer angefasst hat: eine Zeile, die der Dialog nicht darstellen kann, bleibt so stehen.
        const notes = notesInput.value.trim();
        const note = editedFm?.['notes'];
        await this.saveEdit(edit, {
          pattern, patternType, ledgerAccount, priority,
          ...(tagsInput.value === edit.tags.join(', ') ? {} : { tags }),
          ...(aliasesInput.value === edit.aliases.join(', ') ? {} : { aliases }),
          ...(notes === (typeof note === 'string' ? note.trim() : '') ? {} : { notes }),
        });
        return;
      }

      try {
        const existingRules = loadCategorizerRules(this.app);
        const paths = this.getPaths();
        const result = await createCategorizerRule(
          this.app,
          paths.rulesFolder,
          { pattern, patternType, ledgerAccount, tags, aliases, notes: notesInput.value.trim() || undefined },
          existingRules,
          { snapshot: true },
        );

        if (result.conflicts.length > 0) {
          const conflictMsg = result.conflicts.map(c => `"${c.pattern}" (${c.fileA})`).join(', ');
          new Notice(t('notice.ruleSavedConflicts', conflictMsg), 8000);
        } else {
          new Notice(t('notice.ruleSaved', result.slug, result.priority));
        }

        this.close();
        await this.params.onSuccess();
      } catch (err) {
        new Notice(t('notice.genericError', errorMessage(err)));
      }
    };

    const btnCancel = btnRow.createEl('button', { text: t('common.cancel') });
    btnCancel.onclick = () => this.close();
  }

  private frontmatterOf(path: string): Record<string, unknown> | undefined {
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
  }

  /** Die Regeln, gegen die das Muster geprüft wird — beim Bearbeiten ohne die bearbeitete selbst. */
  private otherRules(): ReturnType<typeof loadCategorizerRules> {
    const rules = loadCategorizerRules(this.app);
    const own = this.params.edit?.path;
    if (own === undefined) return rules;
    return { ...rules, counterpartyRules: rules.counterpartyRules.filter(r => r.path !== own), paypalRules: rules.paypalRules.filter(r => r.path !== own) };
  }

  private saving = false;

  /** Rückfrage mit der Wirkung aufs Journal, dann der Lauf. Ein Abbruch lässt den Dialog offen. Solange Rückfrage oder Lauf offen sind, zählt kein zweiter Klick. */
  async saveEdit(edit: CategorizerRule, changes: RuleChanges): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      await this.confirmAndEdit(edit, changes);
    } finally {
      this.saving = false;
    }
  }

  private async confirmAndEdit(edit: CategorizerRule, changes: RuleChanges): Promise<void> {
    const loaded = loadCategorizerRules(this.app);
    const before = [...loaded.counterpartyRules, ...loaded.paypalRules].map(toRuleNote);
    const after = before.map(n => (n.sourceFile === edit.path ? { ...n, ...changes } : n));
    const moved = accountChanges(before, after, this.params.allTransactions);
    const ok = await confirmAction(this.app, {
      title: t('confirm.editRule.title', edit.noteFile),
      message: [t('confirm.editRule.impact', moved)],
      confirmLabel: t('modal.categorizerRule.saveChanges'),
      cancelLabel: t('common.cancel'),
      warning: false,
    });
    if (!ok) return;
    try {
      await editRule(this.app, edit.path, changes);
      new Notice(t('notice.ruleChanged', edit.noteFile));
    } catch (err) {
      new Notice(t('rules.error', errorMessage(err)), 10_000);
      if (!(err instanceof RuleRunError) || err.changed.length === 0) return;
    }
    this.close();
    await this.params.onSuccess();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
