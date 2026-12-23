// vendored from obsidian-kit@0.164.0, src/apps/finance-ledger/obsidian/views/emptyState.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type App } from 'obsidian';
import { t } from '../../strings';
import { renderEmptyState, renderNotConfigured as renderKitNotConfigured } from '../../../../kit-obsidian/empty-state';

const PLUGIN_ID = 'finance-ledger';
const IMPORT_COMMAND = `${PLUGIN_ID}:finance-import-csv`;

/** Der Leerzustand „Plugin nicht eingerichtet": Hinweis plus Knopf auf die Einstellungen. */
export function renderNotConfigured(parent: HTMLElement, app: App, message: string): HTMLElement {
  return renderKitNotConfigured(parent, app, {
    classPrefix: 'fl',
    text: message,
    pluginId: PLUGIN_ID,
    strings: { openSettings: t('empty.openSettings'), settingsUnavailable: t('notice.settingsUnavailable') },
  });
}

/** Der Leerzustand „kein Journal": Hinweis plus Knopf auf den CSV-Import, der erste Schritt zu einem Journal. */
export function renderNoJournal(parent: HTMLElement, app: App, message: string): HTMLElement {
  return renderEmptyState(parent, {
    classPrefix: 'fl',
    text: message,
    action: {
      label: t('dashboard.action.importCsv'),
      onClick: () => {
        const commands = (app as unknown as { commands?: { executeCommandById?: (id: string) => boolean } }).commands;
        commands?.executeCommandById?.(IMPORT_COMMAND);
      },
    },
  });
}
