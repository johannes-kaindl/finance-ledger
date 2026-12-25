// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/ui/settingsTab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import {
  App,
  Plugin,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem,
  type SettingGroupItem,
} from 'obsidian';
import type { PluginData } from '../types/plugin-data';
import type { FinancePathSettings } from '../state/financePaths';
import { formatMoneyAmount, type ColorScheme } from '../../core/views/helpers';
import { getLang, t } from '../../strings';
import { normalizeFolder } from '../../../../kit/folder-hide';
import { FolderSuggest } from '../../../../kit-obsidian/folder-suggest';
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from '../../../../kit-obsidian/settings-overview';
import { settingBodyHost, type SettingControlHost } from '../../../../kit-obsidian/settings_walker';
import { makeActivatable } from '../../../../kit-obsidian/activatable';

export type SettingsAccessor = {
  /** Synchron, weil `getSettingDefinitions()` synchron sein muss (Obsidian ≥1.13
   *  ruft es beim Öffnen ohne await auf) — `main.ts` hält `pluginData` bereits
   *  geladen im Speicher, ein erneutes `loadData()` je Öffnen war nur historisch. */
  getData: () => PluginData;
  saveData: (data: PluginData) => Promise<void>;
};

const COLOR_SCHEMES: ReadonlyArray<{ id: ColorScheme; nameKey: string; descKey: string }> = [
  { id: 'classic', nameKey: 'settings.colorScheme.classic.name', descKey: 'settings.colorScheme.classic.desc' },
  { id: 'monochrome', nameKey: 'settings.colorScheme.monochrome.name', descKey: 'settings.colorScheme.monochrome.desc' },
  { id: 'inverted', nameKey: 'settings.colorScheme.inverted.name', descKey: 'settings.colorScheme.inverted.desc' },
];

// Beispielbeträge für die Live-Vorschau (hledger-Rohvorzeichen).
const PREVIEW_INCOME_RAW = -2500;
const PREVIEW_EXPENSE_RAW = 900;

/**
 * Unterordner und Dateinamen relativ zu `financeRoot` (kein `financeRoot` selbst — das ist ein Vault-Ordner und bekommt die Ordnerauswahl).
 * Sie bleiben Text: der Vorschlag des Kit-Bausteins `folder` listet Ordner des ganzen Vaults mit Vault-Pfad (`Finance/Ledger`), gespeichert wird
 * hier aber der Teil unter `financeRoot` (`Ledger`); ein gewählter Vorschlag würde den Finanzordner doppelt vorn tragen
 * (`resolveFinancePaths` hängt ihn an). Dateinamen (`journalFile` …) sind ohnehin keine Ordner.
 */
const PATH_FIELDS: ReadonlyArray<{ key: keyof FinancePathSettings; nameKey: string; placeholder: string; folder?: true }> = [
  { key: 'ledgerSubdir', nameKey: 'settings.field.ledgerSubdir', placeholder: 'Ledger', folder: true },
  { key: 'journalFile', nameKey: 'settings.field.journalFile', placeholder: 'journal.ledger' },
  { key: 'openingBalancesFile', nameKey: 'settings.field.openingBalancesFile', placeholder: 'opening_balances.ledger' },
  { key: 'accountsFile', nameKey: 'settings.field.accountsFile', placeholder: 'accounts.ledger' },
  { key: 'rulesSubdir', nameKey: 'settings.field.rulesSubdir', placeholder: '55-Categorizer-Rules', folder: true },
  { key: 'basesSubdir', nameKey: 'settings.field.basesSubdir', placeholder: '05-Bases', folder: true },
  { key: 'kategorienSubdir', nameKey: 'settings.field.kategorienSubdir', placeholder: '45-Kategorien', folder: true },
  { key: 'empfaengerSubdir', nameKey: 'settings.field.empfaengerSubdir', placeholder: '60-Empfänger', folder: true },
  { key: 'umsatzSubdir', nameKey: 'settings.field.umsatzSubdir', placeholder: 'Umsätze', folder: true },
  { key: 'kontenFile', nameKey: 'settings.kontenFile.name', placeholder: 'konten.yaml' },
  { key: 'vertraegeFile', nameKey: 'settings.vertraegeFile.name', placeholder: 'vertraege.yaml' },
];

/**
 * Settings-Tab auf `getSettingDefinitions()`: der Host zeichnet die Seite aus den Definitionen (Floor 1.15.1), die Felder erscheinen damit in der
 * Settings-Suche. Ein `display()` daneben gibt es nicht (`obsidianmd/settings-tab/no-deprecated-display`).
 *
 * Live-Vorschau und Farbschema-Kacheln sind `render`-Hatches, ein natives Feld von `SettingDefinitionItem` (`SettingDefinitionRender.render`),
 * keine UI-STANDARD-Abweichung.
 */
export class FinanceSettingTab extends PluginSettingTab implements SettingControlHost {
  private readonly accessor: SettingsAccessor;
  private readonly refreshHub: () => void;
  private previewEl: HTMLElement | null = null;
  private readonly tileEls = new Map<ColorScheme, HTMLElement>();

  constructor(app: App, plugin: Plugin, accessor: SettingsAccessor, refreshHub: () => void) {
    super(app, plugin);
    this.accessor = accessor;
    this.refreshHub = refreshHub;
    installSettingsOverviewRefresh(this, () => this.areas(), plugin);
  }

  // ── Die eine Wahrheit ────────────────────────────────────────────────────
  // Die Seite kommt aus der Kit-Übersicht (Hilfe-Zeile, Bereiche, ab 20 Zeilen Unterseiten). Der Generic-Parameter der Zeilen bindet jeden `key`
  // an ein echtes Feld von `PluginData`: ein Tippfehler bricht den Build, statt zur Laufzeit stumm ins Leere zu greifen.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({
      help: { repo: 'finance-ledger' }, areas: this.areas(), lang: getLang(),
      layout: {
        tab: this,
        value: () => this.accessor.getData().settingsLayout,
        // Scheitert das Speichern, meldet der Baustein den Fehler und zeichnet neu; `saveData` übernimmt den Stand vor dem Schreiben.
        onChange: async (value) => {
          const before = this.accessor.getData();
          try { await this.accessor.saveData({ ...before, settingsLayout: value }); }
          catch (e) { await this.accessor.saveData(before).catch(() => undefined); throw e; }
        },
      },
    });
  }

  /** Fachbereich „Regeln“, dann Ablage, Darstellung und Erweitert (fest benannt vom Kit). */
  private areas(): SettingsArea[] {
    const rules: SettingGroupItem<keyof PluginData>[] = [
      {
        name: t('settings.mergeSourceMode.name'),
        desc: t('settings.mergeSourceMode.desc'),
        control: {
          type: 'dropdown',
          key: 'mergeSourceMode',
          options: {
            deprecate: t('settings.mergeSourceMode.deprecate'),
            delete: t('settings.mergeSourceMode.delete'),
            archive: t('settings.mergeSourceMode.archive'),
          },
        },
      },
      {
        name: t('settings.ruleArchiveFolder.name'),
        desc: t('settings.ruleArchiveFolder.desc'),
        control: { type: 'folder', key: 'ruleArchiveFolder', placeholder: '_Archive' },
      },
    ];
    const storage: SettingGroupItem<keyof PluginData>[] = [
      {
        name: t('settings.financeRoot.name'),
        desc: t('settings.financeRoot.desc'),
        control: { type: 'folder', key: 'financeRoot', placeholder: 'Finance' },
      },
      this.hinweisItem(t('settings.paths.hint')),
      ...PATH_FIELDS.map(
        (field): SettingGroupItem<keyof PluginData> =>
          field.folder
            ? { name: t(field.nameKey), render: (setting: Setting): void => this.renderSubfolderField(setting, field) }
            : { name: t(field.nameKey), control: { type: 'text', key: field.key, placeholder: field.placeholder } },
      ),
    ];
    const appearance: SettingGroupItem<keyof PluginData>[] = [
      {
        name: '',
        render: (setting: Setting): (() => void) => this.renderAmountDisplayIntro(setting),
      },
      {
        name: t('settings.signMode.name'),
        desc: t('settings.signMode.desc'),
        control: {
          type: 'dropdown',
          key: 'signMode',
          options: {
            intuitive: t('settings.signMode.intuitive'),
            accounting: t('settings.signMode.accounting'),
          },
        },
      },
      {
        name: t('settings.colorScheme.name'),
        render: (setting: Setting): void => this.renderColorSchemeTiles(setting),
      },
    ];
    const advanced: SettingGroupItem<keyof PluginData>[] = [
      {
        name: t('settings.projektKey.name'),
        desc: t('settings.projektKey.desc'),
        control: { type: 'text', key: 'projektKey', placeholder: 'projektbezug' },
      },
      {
        name: t('settings.importerCwd.name'),
        desc: t('settings.importerCwd.desc'),
        // Ein Pfad auf dem Rechner, nicht im Vault: keine Ordnerauswahl des Vaults, sondern Text.
        control: { type: 'text', key: 'importerCwd', placeholder: '/absolute/path/to/26-011-finanzplan-importer' },
      },
    ];
    return [
      { kind: 'fach', name: t('settings.area.rules'), desc: t('settings.area.rulesDesc'), items: rules },
      // Ein leerer Finanzordner heißt „nicht eingerichtet“ (der Leerzustand öffnet dann diesen Tab): das Warnzeichen zeigt, welche Unterseite gemeint ist.
      {
        kind: 'storage', items: storage,
        status: () => (this.financeRootEmpty() ? 'warning' : null),
        displayValue: () => (this.financeRootEmpty() ? t('settings.status.noFinanceRoot') : this.financeRoot()),
      },
      { kind: 'appearance', items: appearance },
      { kind: 'advanced', items: advanced },
    ];
  }

  /** Erklärzeile ohne Steuerelement als `render`-Zeile (wie `descRow` der Kit-Übersicht): Obsidian zeichnet eine Zeile ohne Namen und ohne Bedienelement nicht (gemessen an anysource-sideloader, 1.13.7). */
  private hinweisItem(text: string): SettingGroupItem<keyof PluginData> {
    return { name: '', searchable: false, render: (setting) => { setting.setName('').setDesc(text); } };
  }

  /** Unterordner unter `financeRoot` als `render`-Hatch: der Kit-Baustein `folder` speichert den Vault-Pfad, hier gehört der Teil unter `financeRoot` ins Feld (`FolderSuggest` mit `base`). */
  private renderSubfolderField(setting: Setting, field: { key: keyof FinancePathSettings; nameKey: string; placeholder: string }): void {
    setting.setName(t(field.nameKey));
    setting.addText((tx) => {
      tx.setPlaceholder(field.placeholder).setValue(this.pathValue(field.key));
      tx.onChange((value) => { void this.setControlValue(field.key, value); });
      new FolderSuggest(this.app, tx.inputEl, { base: () => this.financeRoot() });
    });
  }

  private pathValue(key: string): string {
    const value = this.getControlValue(key);
    return typeof value === 'string' ? value : '';
  }

  private financeRoot(): string {
    const root = (this.accessor.getData() as unknown as Record<string, unknown>).financeRoot;
    return typeof root === 'string' ? root.trim() : '';
  }

  private financeRootEmpty(): boolean { return this.financeRoot() === ''; }

  // ── SettingControlHost ───────────────────────────────────────────────────
  getControlValue(key: string): unknown {
    return (this.accessor.getData() as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const data = { ...this.accessor.getData() } as PluginData & Record<string, unknown>;

    switch (key) {
      case 'importerCwd': {
        // Keine Existenzprüfung mehr: der Pfad wird nicht mehr ausgeführt, sondern
        // nur in den kopierbaren CLI-Befehl eingesetzt (Berichte, Port-Etappen E4–E7).
        // Ein `existsSync` dafür wäre Node-Zugriff für eine Anzeige.
        data.importerCwd = String(value).trim();
        break;
      }
      // Vault-Ordner (Ordnerauswahl): ohne Schrägstrich am Ende speichern, wie der Vorschlag den Pfad liefert.
      case 'financeRoot':
        data.financeRoot = normalizeFolder(String(value));
        break;
      case 'ruleArchiveFolder':
        data.ruleArchiveFolder = normalizeFolder(String(value));
        break;
      case 'projektKey':
        data.projektKey = String(value).trim();
        break;
      default:
        if (isPathField(key)) {
          data[key] = String(value).trim();
        } else {
          data[key] = value;
        }
    }

    await this.accessor.saveData(data);

    if (key === 'signMode' || key === 'colorScheme') {
      this.refreshHub();
      this.updatePreview();
      if (key === 'colorScheme') this.markSelectedTile();
    }
  }

  // ── F1: Live-Vorschau + Farbschema-Kacheln ──────────────────────────────
  private renderAmountDisplayIntro(setting: Setting): () => void {
    const host = settingBodyHost(setting);
    host.createEl('p', { cls: 'setting-item-description', text: t('settings.amountDisplay.desc') });
    this.previewEl = host.createDiv({ cls: 'fl-display-preview' });
    this.updatePreview();
    return (): void => {
      this.previewEl = null;
    };
  }

  private updatePreview(): void {
    const preview = this.previewEl;
    if (!preview) return;
    const data = this.accessor.getData();
    preview.empty();
    const rows: ReadonlyArray<{ labelKey: string; raw: number; ctx: 'income' | 'expense' }> = [
      { labelKey: 'settings.preview.income', raw: PREVIEW_INCOME_RAW, ctx: 'income' },
      { labelKey: 'settings.preview.expense', raw: PREVIEW_EXPENSE_RAW, ctx: 'expense' },
    ];
    for (const r of rows) {
      const row = preview.createDiv({ cls: 'fl-display-preview-row' });
      row.createSpan({ text: t(r.labelKey) });
      const { text, tone } = formatMoneyAmount(r.raw, r.ctx, data);
      row.createSpan({ cls: `fl-money is-${tone}`, text });
    }
  }

  private renderColorSchemeTiles(setting: Setting): void {
    setting.setDesc(t('settings.colorScheme.desc'));
    const data = this.accessor.getData();
    this.tileEls.clear();
    const tiles = setting.controlEl.createDiv({ cls: 'fl-swatch-tiles' });
    for (const scheme of COLOR_SCHEMES) {
      const tile = tiles.createDiv({ cls: 'fl-swatch-tile' });
      tile.setAttribute('data-scheme', scheme.id);
      const chips = tile.createDiv({ cls: 'fl-swatch-chips' });
      const incomeTone = formatMoneyAmount(PREVIEW_INCOME_RAW, 'income', { ...data, colorScheme: scheme.id }).tone;
      const expenseTone = formatMoneyAmount(PREVIEW_EXPENSE_RAW, 'expense', { ...data, colorScheme: scheme.id }).tone;
      chips.createDiv({ cls: `fl-swatch-chip is-${incomeTone}` });
      chips.createDiv({ cls: `fl-swatch-chip is-${expenseTone}` });
      tile.createDiv({ cls: 'fl-swatch-tile-name', text: t(scheme.nameKey) });
      tile.createDiv({ cls: 'fl-swatch-tile-desc', text: t(scheme.descKey) });
      makeActivatable(tile, () => {
        void this.setControlValue('colorScheme', scheme.id);
      });
      this.tileEls.set(scheme.id, tile);
    }
    this.markSelectedTile();
  }

  private markSelectedTile(): void {
    const current = this.accessor.getData().colorScheme;
    for (const [id, el] of this.tileEls) {
      el.toggleClass('is-selected', id === current);
      el.setAttribute('aria-pressed', String(id === current));
    }
  }
}

function isPathField(key: string): key is keyof FinancePathSettings {
  return PATH_FIELDS.some((f) => f.key === key);
}
