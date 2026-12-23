// vendored from obsidian-kit@0.164.0, src/apps/finance-ledger/obsidian/state/financePaths.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { normalizePath, type App } from 'obsidian';
import { normalizeProjektKey, DEFAULT_PROJEKT_KEY } from '../../core/config/context';
import { t } from '../../strings';
import { normalizeVaultDir } from '../../../../kit/vault-path';

export interface FinancePathSettings {
  financeRoot: string;
  ledgerSubdir: string;
  journalFile: string;
  openingBalancesFile: string;
  accountsFile: string;
  rulesSubdir: string;
  basesSubdir: string;
  kategorienSubdir: string;
  empfaengerSubdir: string;
  umsatzSubdir: string;
  /** Konten-Konfiguration, relativ zum Finanzordner. */
  kontenFile: string;
  /** Vertrags-Konfiguration, relativ zum Finanzordner. Optional — fehlt sie, entstehen keine Vertrags-Notizen. */
  vertraegeFile: string;
  /** Sparziel-Konfiguration, relativ zum Finanzordner. Optional — fehlt sie, entstehen keine Sparziel-Notizen. */
  sparzieleFile: string;
  /** Frontmatter-Schlüssel der Verknüpfung zur Projektnotiz in neu angelegten Notizen (Standard `projektbezug`). */
  projektKey: string;
}

export interface ResolvedFinancePaths {
  isConfigured: boolean;
  root: string;
  journal: string;
  openingBalances: string;
  accounts: string;
  rulesFolder: string;
  basesFolder: string;
  kategorienFolder: string;
  empfaengerFolder: string;
  umsatzDir: string;
  kontenFile: string;
  vertraegeFile: string;
  sparzieleFile: string;
  /** Der Schlüssel der Projektverknüpfung, geprüft (unbrauchbar ergibt `projektbezug`). */
  projektKey: string;
  /**
   * Schnappschüsse vor Schreibvorgängen (GFS-rotiert).
   *
   * Der Punkt-Präfix hält den Ordner aus der Dateiliste und aus der Suche —
   * er ist Rückholbarkeit, kein Vault-Inhalt.
   */
  snapshotsFolder: string;
}

/** Shown in views when no finance root is configured. */
export function notConfiguredMessage(): string {
  return t('common.notConfigured');
}

export const DEFAULT_PATH_SETTINGS: FinancePathSettings = {
  financeRoot: '',
  ledgerSubdir: 'Ledger',
  journalFile: 'journal.ledger',
  openingBalancesFile: 'opening_balances.ledger',
  accountsFile: 'accounts.ledger',
  rulesSubdir: '55-Categorizer-Rules',
  basesSubdir: '05-Bases',
  kategorienSubdir: '45-Kategorien',
  empfaengerSubdir: '60-Empfänger',
  umsatzSubdir: 'Umsätze',
  kontenFile: 'konten.yaml',
  vertraegeFile: 'vertraege.yaml',
  sparzieleFile: 'sparziele.yaml',
  projektKey: DEFAULT_PROJEKT_KEY,
};

const EMPTY: ResolvedFinancePaths = {
  isConfigured: false, root: '', journal: '', openingBalances: '', accounts: '',
  rulesFolder: '', basesFolder: '', kategorienFolder: '', empfaengerFolder: '', umsatzDir: '',
  kontenFile: '', vertraegeFile: '', sparzieleFile: '', projektKey: DEFAULT_PROJEKT_KEY, snapshotsFolder: '',
};

export function resolveFinancePaths(s: FinancePathSettings): ResolvedFinancePaths {
  const root = s.financeRoot.trim();
  if (root === '') return { ...EMPTY };
  const join = (...parts: string[]): string => normalizePath(parts.join('/'));
  const ledgerDir = `${root}/${s.ledgerSubdir}`;
  return {
    isConfigured: true,
    root: normalizePath(root),
    journal: join(ledgerDir, s.journalFile),
    openingBalances: join(ledgerDir, s.openingBalancesFile),
    accounts: join(ledgerDir, s.accountsFile),
    rulesFolder: join(root, s.rulesSubdir),
    snapshotsFolder: join(root, '.fl-snapshots'),
    basesFolder: join(root, s.basesSubdir),
    kategorienFolder: join(root, s.kategorienSubdir),
    empfaengerFolder: join(root, s.empfaengerSubdir),
    umsatzDir: join(root, s.umsatzSubdir),
    kontenFile: join(root, s.kontenFile),
    vertraegeFile: join(root, s.vertraegeFile),
    sparzieleFile: join(root, s.sparzieleFile),
    projektKey: normalizeProjektKey(s.projektKey),
  };
}

/**
 * Umgebungsvariablen, die der Importer-Subprozess braucht, um im richtigen Vault zu
 * arbeiten. Ohne sie fällt er auf `~/ObsidianVault/Finanzplan` zurück: die
 * Vergleichsbasis für die Duplikat-Erkennung ist dann leer (jede Buchung gilt als
 * neu) und Journal wie Notizen landen außerhalb des Vaults — beides ohne Fehlermeldung.
 *
 * Absichtlich leer, wenn etwas fehlt: die bestehende Umgebung unverändert zu lassen
 * ist harmloser, als den Prozess auf ein halb geratenes Ziel zu schicken.
 */
export function buildImporterEnv(
  vaultBasePath: string,
  financeRootRel: string,
): Record<string, string> {
  const base = vaultBasePath.replace(/\/+$/, '');
  const root = normalizeVaultDir(financeRootRel.trim());
  if (!base || !root) return {};
  return {
    FINANCE_VAULT: `${base}/${root}`,
    FINANCE_VAULT_PREFIX: root,
  };
}

/**
 * Bequemer Zugriff auf {@link buildImporterEnv} aus einer View heraus.
 * `basePath` gibt es nur auf dem Desktop (FileSystemAdapter) — dort läuft der
 * Importer ohnehin als einziger.
 */
export function importerEnvFor(app: App, paths: ResolvedFinancePaths): Record<string, string> {
  const basePath = (app.vault.adapter as { basePath?: string }).basePath ?? '';
  return buildImporterEnv(basePath, paths.root);
}
