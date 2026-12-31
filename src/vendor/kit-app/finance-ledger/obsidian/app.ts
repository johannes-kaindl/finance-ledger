// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Ablauf des Plugins: Einstellungen laden, Hub-Ansicht, Ribbon, Befehle, Protokoll-Handler, Neuaufbau und die Aktionen am Obsidian-CLI. `mountFinanceLedger` (`../index.ts`) ruft `load`.
// Regel: `reloadSettings` speichert nicht; die vereinigten Zähler und Zeitpunkte stehen bis zum nächsten eigenen Speichern nur im Speicher.
import { Notice, WorkspaceLeaf, type Plugin } from 'obsidian';
import { getLang, t } from '../strings';
import { DashboardPanel } from './views/DashboardPanel';
import { LedgerPanel } from './views/LedgerPanel';
import { CategoryPanel } from './views/CategoryPanel';
import { SaldoPanel } from './views/SaldoPanel';
import { TBCPanel } from './views/TBCPanel';
import { RulesPanel } from './views/RulesPanel';
import { FinanceHubView, VIEW_TYPE_HUB } from './views/hub/FinanceHubView';
import type { FinancePanel, FinanceTabId, HubNavigate } from './views/hub/panelTypes';
import { FinanceSettingTab } from './ui/settingsTab';
import { ImportCSVModal } from './ui/importCSVModal';
import { invalidateKonten } from '../core/state/konten';
import { DEFAULT_PLUGIN_DATA, mergeLoadedPluginData } from './types/plugin-data';
import type { PluginData } from './types/plugin-data';
import { notConfiguredMessage, resolveFinancePaths, type ResolvedFinancePaths } from './state/financePaths';
import { setStorageApp, loadState, saveState } from './state/filterState';
import type { FilterState, MoneyDisplay } from '../core/views/helpers';
import { missingAccountsLine, notSavedText, rebuildAndRecord, type RebuildOptions } from './rebuild';
import { addOpenSidebarCommand, openSidebarView } from '../../../kit-obsidian/sidebar-view';
import { registerCliActions } from '../../../kit-obsidian/cli-actions';
import { cliState, financeCliActions } from './cli';
import { confirmRebuild } from './ui/confirmOverwrite';
import { openCsvVersions } from './csvVersions';
import { openLedgerVersions } from './versions';
import { refreshSettingsTab } from "../../../kit-obsidian/settings_walker";
import { followSnapshotRenames } from "../../../kit-obsidian/file-snapshot";
import { RULES_PLUGIN_ID } from "./categorizer-rules/ops";

/** Anzeigedauer der Import-Meldung: lang genug, um vier Zahlen zu lesen. */
const REBUILD_NOTICE_MS = 20_000;

type Accessor = {
  loadData: () => Promise<PluginData>;
  saveData: (data: PluginData) => Promise<void>;
  /** Synchron — `FinanceSettingTab.getSettingDefinitions()` braucht sie ohne await
   *  (Obsidian ≥1.13 ruft sie beim Öffnen der Einstellungen direkt auf). */
  getData: () => PluginData;
};

export class FinanceLedgerApp {
  pluginData: PluginData = { ...DEFAULT_PLUGIN_DATA };

  constructor(private readonly plugin: Plugin) {}

  private settingTab: FinanceSettingTab | null = null;

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start, ohne zu speichern. */
  reloadSettings(data: Record<string, unknown>): void {
    const own = this.pluginData;
    const next = mergeLoadedPluginData(data);
    const later = (a: string | null, b: string | null): string | null => (a === null || (b !== null && b > a) ? b : a);
    const reimport = later(own.lastReimportTimestamp, next.lastReimportTimestamp);
    // Stände neben den Einstellungen fallen nicht zurück: der jüngere Neuaufbau bestimmt den Zähler, bei gleichem gilt der höhere.
    if (own.lastReimportTimestamp === next.lastReimportTimestamp) next.rulesAddedSinceReimport = Math.max(own.rulesAddedSinceReimport, next.rulesAddedSinceReimport);
    else if (reimport === own.lastReimportTimestamp) next.rulesAddedSinceReimport = own.rulesAddedSinceReimport;
    next.lastReimportTimestamp = reimport;
    next.rulesChangedAt = later(own.rulesChangedAt, next.rulesChangedAt);
    this.pluginData = next;
    invalidateKonten();
    this.refreshHub();
    if (this.settingTab) refreshSettingsTab(this.settingTab);
  }

  private refreshHub(): void {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      if (leaf.view instanceof FinanceHubView) leaf.view.refresh();
    }
  }

  async load(): Promise<void> {
    const plugin = this.plugin;
    setStorageApp(plugin.app);
    invalidateKonten();

    const loaded = (await plugin.loadData()) as Partial<PluginData> | null;
    this.pluginData = mergeLoadedPluginData(loaded);

    const accessor: Accessor = {
      loadData: () => Promise.resolve({ ...this.pluginData }),
      saveData: async (data: PluginData) => {
        this.pluginData = data;
        await plugin.saveData(data);
      },
      getData: () => this.pluginData,
    };

    const getPaths = (): ResolvedFinancePaths => this.resolvePaths();
    const getDisplay = (): MoneyDisplay => ({
      signMode: this.pluginData.signMode,
      colorScheme: this.pluginData.colorScheme,
    });

    // One hub view (UI-STANDARD §1) holding five panels. The navigate channel is
    // late-bound to the view instance so panels can switch tabs without knowing
    // the plugin or the view.
    followSnapshotRenames(plugin, RULES_PLUGIN_ID);
    plugin.registerView(VIEW_TYPE_HUB, (leaf: WorkspaceLeaf) => {
      let hubRef: FinanceHubView | null = null;
      const navigate: HubNavigate = (id) => hubRef?.showTab(id);
      const panels: FinancePanel[] = [
        new DashboardPanel(plugin.app, accessor, getPaths, navigate, getDisplay, () => this.rebuildJournal()),
        new LedgerPanel(plugin.app, getPaths, getDisplay),
        new CategoryPanel(plugin.app, getPaths, navigate, getDisplay),
        new SaldoPanel(plugin.app, getPaths, getDisplay, () => this.rebuildJournal()),
        new TBCPanel(plugin.app, accessor, getPaths, getDisplay),
        new RulesPanel(plugin.app, accessor, getPaths, navigate, () => this.rebuildJournal()),
      ];
      hubRef = new FinanceHubView(leaf, panels, 'dashboard');
      return hubRef;
    });

    plugin.addRibbonIcon('chart-pie', t('ribbon.openHub'), () => {
      void this.activateHub('dashboard');
    });

    // Kein Mobile-Guard mehr: Dateiauswahl, Ablage über den Vault-Adapter und der
    // Importlauf sind seit 2026-10-03 alle node-frei. Der Subprozess war der
    // einzige Grund, warum der CSV-Import desktop-only war.
    plugin.addRibbonIcon('file-up', t('action.importCsv'), () => {
      this.openImportCSVModal(accessor);
    });

    this.settingTab = new FinanceSettingTab(plugin.app, plugin, accessor, () => { this.refreshHub(); });
    plugin.addSettingTab(this.settingTab);

    plugin.registerObsidianProtocolHandler('finance-ledger', (params) => {
      void this.handleProtocol(params);
    });
    // Legacy-Alias: bestehende obsidian://finance-Deep-Links (vor Rename 2026-06-10)
    plugin.registerObsidianProtocolHandler('finance', (params) => {
      void this.handleProtocol(params);
    });

    const tabCommands: ReadonlyArray<{ id: string; nameKey: string; tab: FinanceTabId }> = [
      { id: 'open-finance-dashboard', nameKey: 'cmd.openDashboard', tab: 'dashboard' },
      { id: 'open-ledger-viewer', nameKey: 'cmd.openLedger', tab: 'ledger' },
      { id: 'open-category-overview', nameKey: 'cmd.openCategory', tab: 'category' },
      { id: 'open-saldo-overview', nameKey: 'cmd.openSaldo', tab: 'saldo' },
      { id: 'open-tbc-triage', nameKey: 'cmd.openTbc', tab: 'tbc' },
      { id: 'open-categorizer-rules', nameKey: 'cmd.openRules', tab: 'rules' },
    ];
    addOpenSidebarCommand(plugin, { id: 'open-sidebar', lang: getLang(), open: () => { void this.activateHub(); } });
    for (const cmd of tabCommands) {
      plugin.addCommand({
        id: cmd.id,
        name: t(cmd.nameKey),
        callback: () => this.activateHub(cmd.tab),
      });
    }

    // UI-STANDARD §11: jede Aktion des Tabs „Regeln“, die in den Vault schreibt, hat einen Befehl; er öffnet den Tab und fragt wie der Knopf.
    const ruleCommands: ReadonlyArray<{ id: string; nameKey: string; run: (panel: RulesPanel) => Promise<void> }> = [
      { id: 'rename-account-in-rules', nameKey: 'cmd.renameAccount', run: (p) => p.renameAccount() },
      { id: 'archive-deprecated-rules', nameKey: 'cmd.archiveDeprecated', run: (p) => p.archiveDeprecated() },
      { id: 'delete-deprecated-rules', nameKey: 'cmd.deleteDeprecated', run: (p) => p.deleteDeprecated() },
      { id: 'restore-last-rule-change', nameKey: 'cmd.restoreRules', run: (p) => p.restoreLast() },
    ];
    for (const cmd of ruleCommands) {
      plugin.addCommand({
        id: cmd.id,
        name: t(cmd.nameKey),
        callback: () => {
          void this.activateHub('rules').then((view) => {
            const panel = view?.panelOf('rules');
            if (panel instanceof RulesPanel) return cmd.run(panel);
            return undefined;
          });
        },
      });
    }

    plugin.addCommand({
      id: 'finance-import-csv',
      // UI-STANDARD §11: Obsidian stellt den Plugin-Namen selbst voran, der Name traegt keinen Praefix (das Ribbon behaelt „Finance: …“).
      name: t('cmd.importCsv'),
      callback: () => this.openImportCSVModal(accessor),
    });

    // Bewusst ohne isMobile-Guard: der eingebaute Import berührt kein
    // Node-Modul. Dass der CSV-Import bisher Desktop-only war, lag allein am
    // Python-Subprozess.
    plugin.addCommand({
      id: 'finance-rebuild-journal',
      name: t('cmd.rebuildJournal'),
      callback: () => {
        void this.rebuildJournal();
      },
    });

    plugin.addCommand({
      id: 'restore-statement-csv',
      name: t('cmd.restoreCsv'),
      callback: () => {
        const paths = this.resolvePaths();
        if (!paths.isConfigured) {
          new Notice(notConfiguredMessage());
          return;
        }
        void openCsvVersions(plugin.app, paths.umsatzDir);
      },
    });

    plugin.addCommand({
      id: 'restore-ledger-version',
      name: t('cmd.restoreLedger'),
      callback: () => {
        const paths = this.resolvePaths();
        if (!paths.isConfigured) {
          new Notice(notConfiguredMessage());
          return;
        }
        void openLedgerVersions(plugin.app, paths.journal);
      },
    });

    // The commands at the Obsidian CLI (`finance-ledger:status` and the actions of `obsidian/cli.ts`); nothing on an app without the API.
    const ruleCreated = (): Promise<void> => accessor.saveData({ ...this.pluginData, rulesAddedSinceReimport: this.pluginData.rulesAddedSinceReimport + 1 });
    registerCliActions(plugin, financeCliActions(getPaths, ruleCreated, this.rebuildAccessor()), { state: () => cliState(this.pluginData) });
  }

  /** Woher der Neuaufbau den Stand liest und wohin er ihn zurückschreibt; derselbe für den Befehl und das CLI. */
  private rebuildAccessor(): RebuildOptions['accessor'] {
    return {
      loadData: () => Promise.resolve({ ...this.pluginData }),
      saveData: async (data) => {
        this.pluginData = data;
        await this.plugin.saveData(data);
      },
    };
  }

  /**
   * Baut journal.ledger, accounts.ledger und opening_balances.ledger aus den
   * CSVs neu auf und zieht Konto- und Vertrags-Notizen nach — im Plugin, ohne
   * Python.
   *
   * Die Konto-Notizen gehören dazu, auch wenn der Befehlsname nur vom Journal
   * spricht: die Saldo-Übersicht liest `saldo_eur` aus ihnen. Ein Lauf, der sie
   * ausließe, hinterließe genau den Zustand, den Jay am 2026-08-01 gemeldet hat
   * — neue Buchungen, alte Kontostände.
   *
   * Berichte (E5) und Kategorie-, Empfänger- und Tx-Typ-Notizen (E6) schreibt der
   * Lauf ebenfalls, dazu Mandate, Sparziele und Regel-Rümpfe (E7);
   * nur den Import-Report erzeugt noch der Importer-Subprozess.
   */
  private async rebuildJournal(): Promise<void> {
    const paths = this.resolvePaths();
    if (!(await confirmRebuild(this.plugin.app))) return;
    new Notice(t('notice.rebuildRunning'));
    try {
      const result = await rebuildAndRecord({
        app: this.plugin.app,
        paths,
        accessor: this.rebuildAccessor(),
      });
      if (result.files.length === 0) {
        new Notice(t('notice.rebuildNoFiles', paths.umsatzDir));
        return;
      }
      // Bewusst lange stehen lassen: die Meldung trägt vier Zahlen, die man
      // gegen die Erwartung prüfen will. Obsidians Standarddauer reicht dafür
      // nicht — sie war weg, bevor sie gelesen war.
      const lines = [
        t(
          'notice.rebuildSuccess',
          String(result.transactionCount),
          String(result.files.length),
          String(result.duplicatesSkipped),
          String(result.unkategorisiert),
        ),
      ];
      const missing = missingAccountsLine(result, paths);
      if (missing) lines.push(missing);
      if (result.notesWritten > 0) {
        lines.push(t('notice.rebuildNotes', String(result.notesWritten)));
      }
      if (result.reportsWritten > 0) {
        lines.push(t('notice.rebuildReports', String(result.reportsWritten)));
      }
      if (result.dimensionNotesWritten > 0) {
        lines.push(t('notice.rebuildDimensionNotes', String(result.dimensionNotesWritten)));
      }
      if (result.mandatNotesWritten > 0) {
        lines.push(t('notice.rebuildMandates', String(result.mandatNotesWritten)));
      }
      if (result.importReportWritten) {
        lines.push(t('notice.rebuildImportReport'));
      }
      if (result.sparzielNotesWritten > 0) {
        lines.push(t('notice.rebuildSavingsGoals', String(result.sparzielNotesWritten)));
      }
      if (result.sparzielSkipped.length > 0) {
        lines.push(
          t('notice.rebuildSavingsGoalsSkipped', String(result.sparzielSkipped.length), result.sparzielSkipped.join('; ')),
        );
      }
      if (result.ruleBodiesWritten > 0) {
        lines.push(t('notice.rebuildRuleBodies', String(result.ruleBodiesWritten)));
      }
      // Eine halbfertige Regel-Notiz sieht im Vault vollständig aus und wirkt
      // einfach nicht — deshalb hier benennen statt still verwerfen.
      if (result.incompleteRules.length > 0) {
        lines.push(
          t(
            'notice.rebuildIncompleteRules',
            String(result.incompleteRules.length),
            result.incompleteRules.join(', '),
          ),
        );
      }
      const notSaved = notSavedText(result);
      if (notSaved !== null) lines.push(notSaved);
      new Notice(lines.join('\n\n'), REBUILD_NOTICE_MS);
      this.refreshFinanceHub();
    } catch (e) {
      // ConfigError und InputFormatError tragen eine Meldung, die für sich
      // steht — sie wird unverändert gezeigt, nie als Stacktrace.
      new Notice(t('notice.rebuildError', (e as Error).message), 15_000);
    }
  }

  private resolvePaths(): ResolvedFinancePaths {
    return resolveFinancePaths(this.pluginData);
  }

  private openImportCSVModal(accessor: Accessor): void {
    const modal = new ImportCSVModal(this.plugin.app, accessor, () => this.resolvePaths(), {
      onImportSuccess: () => {
        this.refreshFinanceHub();
        return Promise.resolve();
      },
    });
    modal.open();
  }

  private refreshFinanceHub(): void {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const view = leaf.view;
      if (view instanceof FinanceHubView) view.refresh();
    }
  }

  // Leaves werden bewusst nicht beim Unload detached (Obsidian-Vorgabe: würde das User-Layout zerstören).

  private async activateHub(tab?: FinanceTabId): Promise<FinanceHubView | null> {
    const leaf = await openSidebarView(this.plugin.app.workspace, VIEW_TYPE_HUB);
    // Erst nach dem Aufdecken: eine zurückgestellte Ansicht (deferred view) ist vorher noch kein FinanceHubView.
    const view = leaf?.view instanceof FinanceHubView ? leaf.view : null;
    if (tab) view?.showTab(tab);
    return view;
  }

  private async handleProtocol(params: Record<string, string>): Promise<void> {
    if (params.mode !== 'filter') return;

    const next: FilterState = {
      ...loadState(),
      kategorie: params.kategorie ?? '',
      empfaenger: params.empfaenger ?? '',
      account: params.account ?? '',
    };
    saveState(next);

    // Open the hub on the ledger tab; its onShow reads the filter we just wrote.
    await this.activateHub('ledger');
  }
}
