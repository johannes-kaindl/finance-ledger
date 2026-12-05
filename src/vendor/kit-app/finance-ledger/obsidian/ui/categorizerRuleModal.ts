// vendored from obsidian-kit@0.126.0, src/apps/finance-ledger/obsidian/ui/categorizerRuleModal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Modal, Notice, Setting, setIcon } from 'obsidian';
import type { Transaction } from '../../core/parser/ledger';
import { loadCategorizerRules } from '../categorizer-rules/loader';
import { checkRulePattern } from '../categorizer-rules/check';
import { createCategorizerRule } from '../categorizer-rules/writer';
import { ObsidianVaultPort } from '../vault-port';
import { loadAccountSuggestions } from '../categorizer-rules/accountSuggestions';
import type { ResolvedFinancePaths } from '../state/financePaths';
import { t } from '../../strings';
import { splitList } from '../../../../kit/split-list';
import { openNote } from '../../../../kit-obsidian/open-note';
import { errorMessage } from '../../../../kit/error-message';

export interface RuleModalParams {
  counterparty: string;
  allTransactions: Transaction[];
  onSuccess: () => Promise<void>;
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
    contentEl.createEl('h3', { text: t('modal.categorizerRule.title') });

    // Pattern input
    let patternInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.pattern.name'))
      .setDesc(t('modal.categorizerRule.pattern.desc'))
      .addText(text => {
        text.setValue(this.params.counterparty.toLowerCase());
        patternInput = text.inputEl;
      });

    // Pattern-Type dropdown
    let typeSelect!: HTMLSelectElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.patternType.name'))
      .addDropdown(dd => {
        dd.addOption('substring', t('modal.categorizerRule.patternType.substring'))
          .addOption('paypal-sub', t('modal.categorizerRule.patternType.paypalSub'))
          .setValue('substring');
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
      .addText(text => { tagsInput = text.inputEl; });

    // Aliases input
    let aliasesInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.aliases.name'))
      .setDesc(t('modal.categorizerRule.aliases.desc'))
      .addText(text => { aliasesInput = text.inputEl; });

    // Notes input
    let notesInput!: HTMLInputElement;
    new Setting(contentEl)
      .setName(t('modal.categorizerRule.note.name'))
      .setDesc(t('modal.categorizerRule.note.desc'))
      .addText(text => { notesInput = text.inputEl; });

    // Live preview section
    const preview = contentEl.createDiv({ cls: 'fl-surface' });

    const conflictEl = preview.createDiv();
    const matchEl = preview.createDiv();
    const slugEl = preview.createDiv();

    // Buttons declared before updatePreview so the closure can disable btnSave
    const btnRow = contentEl.createDiv({ cls: 'fl-row-actions' });

    const btnSave = btnRow.createEl('button', { text: t('modal.categorizerRule.saveRule'), cls: 'fl-grow mod-cta' });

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
        loadCategorizerRules(this.app),
        slug => !!this.app.vault.getAbstractFileByPath(`${this.getPaths().rulesFolder}/${slug}.md`),
      );

      slugEl.toggleClass('fl-error', slugFileExists);
      slugEl.empty();
      if (slugFileExists) {
        setIcon(slugEl.createSpan({ cls: 'fl-inline-icon' }), 'alert-triangle');
        slugEl.createSpan({ text: t('modal.categorizerRule.slugExists', `${effectiveSlug}.md`) });
        const openLink = slugEl.createSpan({ cls: 'fl-link-affordance', text: t('modal.categorizerRule.openExisting') });
        openLink.onclick = (e) => {
          void openNote(this.app, `${this.getPaths().rulesFolder}/${effectiveSlug}.md`, { event: e });
          this.close();
        };
      } else {
        slugEl.setText(t('modal.categorizerRule.slug', effectiveSlug));
      }

      matchEl.empty();
      matchEl.createSpan({ text: t('modal.categorizerRule.matches', tbcMatches) });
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

      btnSave.disabled = slugFileExists || hasPatternConflict;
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

      try {
        const existingRules = loadCategorizerRules(this.app);
        const paths = this.getPaths();
        const result = await createCategorizerRule(
          this.app,
          paths.rulesFolder,
          { pattern, patternType, ledgerAccount, tags, aliases, notes: notesInput.value.trim() || undefined },
          existingRules,
          // Schnappschuss des Regel-Ordners vor dem Schreiben, GFS-rotiert. Der
          // Vorgänger (git commit im Vault) stand hier nie — der Parameter dafür
          // wurde von keinem Aufrufer gesetzt.
          {
            snapshot: {
              vault: new ObsidianVaultPort(this.app),
              snapshotsFolder: paths.snapshotsFolder,
            },
          },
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

  onClose(): void {
    this.contentEl.empty();
  }
}
