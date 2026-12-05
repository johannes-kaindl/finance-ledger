// vendored from obsidian-kit@0.131.0, src/apps/finance-ledger/obsidian/ui/settingsTab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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
import { t } from '../../strings';
import { githubHelpUrls, helpSettingDefinition } from '../../../../kit-obsidian/help-setting';
import { settingBodyHost, type SettingControlHost } from '../../../../kit-obsidian/settings_walker';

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

/** Reine Text-Pfadfelder (kein `financeRoot` — das bekommt Placeholder + eigenen Platz). */
const ADVANCED_PATH_FIELDS: ReadonlyArray<{ key: keyof FinancePathSettings; nameKey: string; placeholder: string }> = [
  { key: 'ledgerSubdir', nameKey: 'settings.field.ledgerSubdir', placeholder: 'Ledger' },
  { key: 'journalFile', nameKey: 'settings.field.journalFile', placeholder: 'journal.ledger' },
  { key: 'openingBalancesFile', nameKey: 'settings.field.openingBalancesFile', placeholder: 'opening_balances.ledger' },
  { key: 'accountsFile', nameKey: 'settings.field.accountsFile', placeholder: 'accounts.ledger' },
  { key: 'rulesSubdir', nameKey: 'settings.field.rulesSubdir', placeholder: '55-Categorizer-Rules' },
  { key: 'basesSubdir', nameKey: 'settings.field.basesSubdir', placeholder: '05-Bases' },
  { key: 'kategorienSubdir', nameKey: 'settings.field.kategorienSubdir', placeholder: '45-Kategorien' },
  { key: 'empfaengerSubdir', nameKey: 'settings.field.empfaengerSubdir', placeholder: '60-Empfänger' },
  { key: 'umsatzSubdir', nameKey: 'settings.field.umsatzSubdir', placeholder: 'Umsätze' },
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
  }

  // ── Die eine Wahrheit ────────────────────────────────────────────────────
  // Der Generic-Parameter bindet jeden `key` an ein echtes Feld von `PluginData`:
  // ein Tippfehler bricht den Build, statt zur Laufzeit stumm ins Leere zu greifen.
  getSettingDefinitions(): SettingDefinitionItem<keyof PluginData>[] {
    return [
      // §8 Hilfe-Zeile: erstes Element, vor jeder Überschrift.
      helpSettingDefinition({
        ...githubHelpUrls('finance-ledger'),
        texts: {
          name: t('settings.help.name'),
          desc: t('settings.help.desc'),
          openDocs: t('settings.help.openDocs'),
          reportIssue: t('settings.help.reportIssue'),
        },
      }),
      {
        type: 'group',
        heading: t('settings.heading.amountDisplay'),
        items: [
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
        ],
      },
      {
        type: 'group',
        heading: t('settings.heading.vaultPaths'),
        items: [
          {
            name: t('settings.financeRoot.name'),
            desc: t('settings.financeRoot.desc'),
            control: { type: 'text', key: 'financeRoot', placeholder: 'Finance' },
          },
          {
            name: t('settings.projektKey.name'),
            desc: t('settings.projektKey.desc'),
            control: { type: 'text', key: 'projektKey', placeholder: 'projektbezug' },
          },
        ],
      },
      {
        type: 'group',
        heading: t('settings.heading.advancedPaths'),
        items: [
          this.hinweisItem(t('settings.advancedPaths.desc')),
          ...ADVANCED_PATH_FIELDS.map(
            (field): SettingGroupItem<keyof PluginData> => ({
              name: t(field.nameKey),
              control: { type: 'text', key: field.key, placeholder: field.placeholder },
            }),
          ),
        ],
      },
      {
        type: 'group',
        heading: t('settings.heading.rules'),
        items: [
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
        ],
      },
      {
        type: 'group',
        heading: t('settings.heading.importerIntegration'),
        items: [
          {
            name: t('settings.importerCwd.name'),
            desc: t('settings.importerCwd.desc'),
            control: {
              type: 'text',
              key: 'importerCwd',
              placeholder: '/absolute/path/to/26-011-finanzplan-importer',
            },
          },
        ],
      },
    ];
  }

  /** Informationszeile ohne Steuerelement (Muster aus `anysource-sideloader`). */
  private hinweisItem(text: string): SettingGroupItem<keyof PluginData> {
    return { name: '', desc: text, render: (row: Setting): void => void row.setDesc(text) };
  }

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
      case 'financeRoot':
        data.financeRoot = String(value).trim();
        break;
      case 'ruleArchiveFolder':
        data.ruleArchiveFolder = String(value).trim();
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
      tile.onclick = (): void => {
        void this.setControlValue('colorScheme', scheme.id);
      };
      this.tileEls.set(scheme.id, tile);
    }
    this.markSelectedTile();
  }

  private markSelectedTile(): void {
    const current = this.accessor.getData().colorScheme;
    for (const [id, el] of this.tileEls) el.toggleClass('is-selected', id === current);
  }
}

function isPathField(key: string): key is keyof FinancePathSettings {
  return ADVANCED_PATH_FIELDS.some((f) => f.key === key);
}
