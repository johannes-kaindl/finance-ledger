// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/obsidian/views/slugMaps.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from 'obsidian';
import { cleanAccountName } from '../../../../kit/hledger-accounts';
import type { SlugMaps } from '../../core/views/helpers';
import { isInFolder } from '../../../../kit/folder-scope';

/** Reads a string-valued frontmatter key, narrowing the untyped cache safely. */
function frontmatterString(frontmatter: unknown, key: string): string | undefined {
  if (typeof frontmatter !== 'object' || frontmatter === null) return undefined;
  const value = (frontmatter as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

export function loadSlugMaps(
  app: App,
  folders: { kategorienFolder: string; empfaengerFolder: string },
): Promise<SlugMaps> {
  return new Promise((resolve) => resolve(readSlugMaps(app, folders)));
}

function readSlugMaps(app: App, folders: { kategorienFolder: string; empfaengerFolder: string }): SlugMaps {
  const kategorieToPrefix = new Map<string, string>();
  const empfaengerToAccount = new Map<string, string>();

  const allFiles = app.vault.getMarkdownFiles();
  for (const file of allFiles) {
    if (isInFolder(file.path, folders.kategorienFolder)) {
      const fm = app.metadataCache.getFileCache(file)?.frontmatter;
      const slug = frontmatterString(fm, 'kategorie_slug');
      const prefix = frontmatterString(fm, 'kategorie_prefix');
      if (slug !== undefined && prefix !== undefined) {
        kategorieToPrefix.set(slug, cleanAccountName(prefix));
      }
    } else if (isInFolder(file.path, folders.empfaengerFolder)) {
      const fm = app.metadataCache.getFileCache(file)?.frontmatter;
      const slug = frontmatterString(fm, 'empfaenger_slug');
      const account = frontmatterString(fm, 'ledger_account');
      if (slug !== undefined && account !== undefined) {
        empfaengerToAccount.set(slug, cleanAccountName(account));
      }
    }
  }

  return { kategorieToPrefix, empfaengerToAccount };
}
