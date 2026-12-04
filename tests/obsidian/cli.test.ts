// The plugin's commands at the Obsidian CLI, wired through the real `onload` against the kit mock (`runCli` stands in for the CLI).
// The vault is invented. What only the real CLI can show is not claimed here.
import { describe, expect, it, vi } from 'vitest';

vi.mock('obsidian', async () => await import('../vendor/kit/obsidian-mock'));

import { Plugin, TFile, makeFakeApp, runCli } from '../vendor/kit/obsidian-mock';
import FinancePlugin from '../../src/main';
import { cliState, financeCliActions } from '../../src/obsidian/cli';
import { DEFAULT_PLUGIN_DATA, type PluginData } from '../../src/types/plugin-data';
import { resolveFinancePaths } from '../../src/state/financePaths';
import { registerCliActions } from '../../src/vendor/kit-obsidian/cli-actions';
import { validateCliEnvelope, validateCliStatus } from '../../src/vendor/kit/cli-contract';

const MANIFEST = { id: 'finance-ledger', name: 'Finance Ledger', version: '9.9.9' };
const READS = ['tbc', 'balances', 'categories', 'rule-check'] as const;
const COMMANDS = ['finance-ledger:status', ...READS.map((a) => `finance-ledger:${a}`)];

const JOURNAL = 'Money/Ledger/journal.ledger';
const OPENING = 'Money/Ledger/opening_balances.ledger';

function tx(date: string, who: string, bank: string, amount: number, other: string, tbc = false): string {
  return [
    `${date} * ${who}`,
    ...(tbc ? ['    ; :tbc:'] : []),
    `    ${bank}    ${amount.toFixed(2)} EUR`,
    `    ${other}    ${(-amount).toFixed(2)} EUR`,
  ].join('\n');
}

const LEDGER = [
  tx('2026-02-01', 'Power Co', 'Aktiva:Giro', -10, 'Ausgaben:Wohnen:Strom'),
  tx('2026-03-05', 'Corner Bakery', 'Aktiva:Giro', -4.5, 'Ausgaben:Unkategorisiert', true),
  tx('2026-04-02', 'Gas Club', 'Aktiva:Giro', -12, 'Ausgaben:Unkategorisiert', true),
  tx('2026-04-07', 'Corner Bakery', 'Aktiva:Giro', -5.6, 'Ausgaben:Unkategorisiert', true),
  tx('2026-04-09', 'Bike Shop', 'Aktiva:Giro', -80, 'Ausgaben:Unkategorisiert', true),
  tx('2026-04-10', 'Water Works', 'Aktiva:Cash', -30, 'Ausgaben:Wohnen:Wasser'),
  tx('2026-04-28', 'Employer', 'Aktiva:Giro', 2000, 'Einnahmen:Gehalt'),
].join('\n\n') + '\n';

const OPENING_TEXT = '2026-03-01 * Eröffnungsbilanz Aktiva:Giro\n    Aktiva:Giro    1000.00 EUR\n    Eigenkapital:Start    -1000.00 EUR\n';

const RULES: Record<string, Record<string, unknown>> = {
  'Elsewhere/Private Note.md': {
    kategorie: 'categorizer-rule', pattern: 'gas club', pattern_type: 'substring', ledger_account: 'Ausgaben:Verein', priority: 100, aliases: ['gc'],
  },
};

interface Setup {
  files?: Record<string, string>;
  existing?: string[];
  data?: Partial<PluginData>;
}

function fakeApp(setup: Setup = {}) {
  const files = setup.files ?? { [JOURNAL]: LEDGER, [OPENING]: OPENING_TEXT };
  const app = makeFakeApp();
  app.vault.adapter.read.mockImplementation(async (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error(`ENOENT ${path}`);
    return text;
  });
  app.vault.getMarkdownFiles.mockReturnValue(Object.keys(RULES).map((p) => new TFile(p)));
  app.metadataCache.getFileCache.mockImplementation((f: TFile) => ({ frontmatter: RULES[f.path] }));
  app.vault.getAbstractFileByPath.mockImplementation((p: string) => (setup.existing?.includes(p) ? new TFile(p) : null));
  return app;
}

const construct = (app: unknown): FinancePlugin => new (FinancePlugin as unknown as new (a: unknown, m: unknown) => FinancePlugin)(app, MANIFEST);

async function loaded(setup: Setup = {}) {
  const app = fakeApp(setup);
  const plugin = construct(app);
  const fake = plugin as unknown as Plugin;
  await fake.saveData({ financeRoot: 'Money', ...setup.data });
  const saved = vi.spyOn(fake, 'saveData');
  await plugin.onload();
  return { app, plugin: fake, saved };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Envelope = { ok: boolean; effect?: string; data?: any; error?: { code: string; message: string; hint?: string }; command: string };

async function call(plugin: Plugin, action: string, params: Record<string, string> = {}): Promise<Envelope> {
  const raw = await runCli(plugin, `finance-ledger:${action}`, { ...params, format: 'json' });
  const envelope = JSON.parse(raw) as Envelope;
  expect(validateCliEnvelope(envelope)).toEqual([]);
  return envelope;
}

const REQUIRED: Record<string, Record<string, string>> = { 'rule-check': { pattern: 'bakery' } };

describe('registration', () => {
  it('describes its actions without defects', () => {
    const data = { ...DEFAULT_PLUGIN_DATA, financeRoot: 'Money' };
    const registration = registerCliActions(
      new Plugin(makeFakeApp(), MANIFEST) as never,
      financeCliActions(() => resolveFinancePaths(data)),
      { state: () => cliState(data) },
    );
    expect(registration.defects).toEqual([]);
    expect(registration.commands).toEqual(COMMANDS);
  });

  it('is wired in onload', async () => {
    const { plugin } = await loaded();
    expect(Object.keys(plugin.cliHandlers)).toEqual(COMMANDS);
  });

  it('loads where the app has no CLI API', async () => {
    const plugin = construct(fakeApp());
    (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
    await expect(plugin.onload()).resolves.toBeUndefined();
    expect(Object.keys((plugin as unknown as Plugin).cliHandlers)).toEqual([]);
  });
});

describe('status', () => {
  it('shows a positive list of settings and no folder name', async () => {
    const { plugin } = await loaded({ data: { lastReimportTimestamp: '2026-04-29T10:00:00.000Z', rulesAddedSinceReimport: 2, importerCwd: 'somewhere/private' } });
    const envelope = await call(plugin, 'status');
    expect(validateCliStatus(envelope)).toEqual([]);
    expect(envelope.data.state).toEqual({
      finance_folder_set: true,
      last_reimport: '2026-04-29T10:00:00.000Z',
      rules_added_since_reimport: 2,
      sign_mode: 'intuitive',
      color_scheme: 'classic',
    });
    expect(JSON.stringify(envelope)).not.toMatch(/Money|somewhere/);
  });

  it('says never and not set on a fresh install', async () => {
    const { plugin } = await loaded({ data: { financeRoot: '' } });
    const envelope = await call(plugin, 'status');
    expect(envelope.data.state).toMatchObject({ finance_folder_set: false, last_reimport: 'never' });
  });
});

describe.each(READS)('%s: what every reading action does', (action) => {
  const params = REQUIRED[action] ?? {};

  it('is refused without a finance folder', async () => {
    const { plugin } = await loaded({ data: { financeRoot: '' } });
    expect((await call(plugin, action, params)).error?.code).toBe('refused');
  });

  it('is not-found without a journal and names the path', async () => {
    const { plugin } = await loaded({ files: {} });
    const envelope = await call(plugin, action, params);
    expect(envelope.error?.code).toBe('not-found');
    expect(envelope.error?.message).toContain(JOURNAL);
  });

  it.each<Record<string, string>>([{ bogus: '1' }, { 'dry-run': 'true' }, { vault: 'elsewhere' }, { path: JOURNAL }])('answers usage for %o', async (extra) => {
    const { plugin } = await loaded();
    expect((await call(plugin, action, { ...params, ...extra })).error?.code).toBe('usage');
  });

  it('writes nothing', async () => {
    const { app, plugin, saved } = await loaded();
    const envelope = await call(plugin, action, params);
    expect(envelope).toMatchObject({ ok: true, effect: 'none' });
    for (const write of [app.vault.adapter.write, app.vault.adapter.writeBinary, app.vault.adapter.mkdir, app.vault.create, app.vault.modify]) {
      expect(write).not.toHaveBeenCalled();
    }
    expect(saved).not.toHaveBeenCalled();
  });

  it('reports findings of the parser as counts, without the lines', async () => {
    const broken = `${LEDGER}\n2026-04-30 * Broken\n    Aktiva:Giro    -1.00 EUR\n    this line is no posting\n`;
    const { plugin } = await loaded({ files: { [JOURNAL]: broken } });
    const envelope = await call(plugin, action, params);
    expect(envelope.data.diagnostics).toEqual({ skipped_lines: 1, unbalanced: 1, suspicious_amounts: 0 });
    expect(JSON.stringify(envelope)).not.toContain('no posting');
  });
});

describe('tbc', () => {
  it('lists the counterparties without a rule, by name, as the tab does', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'tbc');
    expect(envelope.data).toMatchObject({ journal: JOURNAL, counterparty_count: 2, transaction_count: 3, total_eur: 90.1, limit: 20 });
    expect(envelope.data.counterparties).toEqual([
      { counterparty: 'Bike Shop', transactions: 1, amount_eur: 80 },
      { counterparty: 'Corner Bakery', transactions: 2, amount_eur: 10.1 },
    ]);
  });

  it('cuts the list at limit= and keeps the totals', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'tbc', { limit: '1' });
    expect(envelope.data.counterparties).toHaveLength(1);
    expect(envelope.data).toMatchObject({ counterparty_count: 2, limit: 1 });
  });

  it.each(['0', 'ten', '1.5', '1001'])('answers usage for limit=%s', async (limit) => {
    const { plugin } = await loaded();
    expect((await call(plugin, 'tbc', { limit })).error?.code).toBe('usage');
  });

  it('answers as text and says what it read', async () => {
    const { plugin } = await loaded();
    const text = await runCli(plugin, 'finance-ledger:tbc', {});
    expect(text.split('\n')[0]).toContain(JOURNAL);
    expect(text).toContain('Corner Bakery: 2 transactions, 10.10 EUR');
  });
});

describe('balances', () => {
  it('adds the postings after the opening date to the opening balance', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'balances');
    expect(envelope.data).toMatchObject({ journal: JOURNAL, account_count: 2, total_eur: 2867.9, limit: 20 });
    expect(envelope.data.accounts).toEqual([
      { account: 'Aktiva:Giro', balance_eur: 2897.9, has_opening_balance: true, as_of: '2026-03-01', postings: 5, last_date: '2026-04-28' },
      { account: 'Aktiva:Cash', balance_eur: -30, has_opening_balance: false, as_of: null, postings: 1, last_date: '2026-04-10' },
    ]);
  });

  it('cuts the list at limit= and keeps the total over all accounts', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'balances', { limit: '1' });
    expect(envelope.data.accounts).toHaveLength(1);
    expect(envelope.data).toMatchObject({ account_count: 2, total_eur: 2867.9 });
  });

  it('answers usage for a bad limit', async () => {
    const { plugin } = await loaded();
    expect((await call(plugin, 'balances', { limit: '-1' })).error?.code).toBe('usage');
  });
});

describe('categories', () => {
  it('sums the expenses of all dates by default, parents before their children', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'categories');
    expect(envelope.data).toMatchObject({ journal: JOURNAL, kind: 'expense', from: null, to: null, transaction_count: 7, row_count: 5 });
    expect(envelope.data.categories.map((c: { category: string }) => c.category)).toEqual([
      'Ausgaben', 'Ausgaben:Unkategorisiert', 'Ausgaben:Wohnen', 'Ausgaben:Wohnen:Wasser', 'Ausgaben:Wohnen:Strom',
    ]);
    expect(envelope.data.categories[0]).toEqual({ category: 'Ausgaben', level: 0, amount_eur: 142.1, postings: 6, share_percent: 100 });
  });

  it('takes a range, both ends included, and a kind', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'categories', { from: '2026-04-09', to: '2026-04-28', kind: 'income' });
    expect(envelope.data).toMatchObject({ kind: 'income', from: '2026-04-09', to: '2026-04-28', transaction_count: 3 });
    expect(envelope.data.categories.at(-1)).toMatchObject({ category: 'Einnahmen:Gehalt', amount_eur: -2000 });
  });

  it('takes kind=all', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'categories', { kind: 'all', limit: '100' });
    expect(envelope.data.categories.map((c: { category: string }) => c.category)).toContain('Aktiva:Giro');
  });

  it('cuts the rows at limit= and says how many there are', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'categories', { limit: '2' });
    expect(envelope.data.categories).toHaveLength(2);
    expect(envelope.data.row_count).toBe(5);
  });

  it.each<Record<string, string>>([
    { from: '2026-4-1' }, { to: '2026-02-30' }, { from: '' }, { from: '2026-05-01', to: '2026-04-01' }, { kind: 'both' }, { limit: 'x' },
  ])('answers usage for %o', async (params) => {
    const { plugin } = await loaded();
    expect((await call(plugin, 'categories', params)).error?.code).toBe('usage');
  });
});

describe('rule-check', () => {
  it('counts the matches and names the note a rule would get', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'rule-check', { pattern: ' Corner ' });
    expect(envelope.data).toEqual({
      pattern: 'Corner', type: 'substring', journal: JOURNAL, open_matches: 2, classified_matches: 0,
      note: 'Money/55-Categorizer-Rules/corner.md', note_exists: false, pattern_taken: false, savable: true,
      diagnostics: { skipped_lines: 0, unbalanced: 0, suspicious_amounts: 0 },
    });
  });

  it('says a taken pattern or alias, without naming the note that holds it', async () => {
    const { plugin } = await loaded();
    const envelope = await call(plugin, 'rule-check', { pattern: 'gc' });
    expect(envelope.data).toMatchObject({ pattern_taken: true, savable: false });
    expect(JSON.stringify(envelope)).not.toContain('Private Note');
  });

  it('says an existing note file, as the dialog does', async () => {
    const { plugin } = await loaded({ existing: ['Money/55-Categorizer-Rules/water.md'] });
    const envelope = await call(plugin, 'rule-check', { pattern: 'water', type: 'paypal-sub' });
    expect(envelope.data).toMatchObject({ type: 'paypal-sub', classified_matches: 1, note_exists: true, savable: false });
  });

  it.each<Record<string, string>>([{}, { pattern: '' }, { pattern: '   ' }, { pattern: 'x', type: 'regex' }])('answers usage for %o', async (params) => {
    const { plugin } = await loaded();
    expect((await call(plugin, 'rule-check', params)).error?.code).toBe('usage');
  });
});
