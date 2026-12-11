// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`finance-ledger:<name>`), under the contract of the kit (`cli-actions`).
// `rule-create` writes one rule note the way the dialog does, `rebuild` runs the command "rebuild journal", `filter-preset-save` and
// `filter-preset-delete` change the presets of this device; the others read. Each one translates parameters into the call the surface makes
// and the result into an answer; the work is in `ledgerReads.ts`, `views/helpers.ts`, `categorizer-rules/` and `rebuild.ts`.
// There is no `csv-import`: it takes a file from outside the vault and asks before it overwrites. A CSV put into the CSV folder is
// checked with `csv-check` and read by `rebuild`. Every list of personal data is cut at `limit=`, and nothing is
// named that lies outside the finance folder. The answers are English and do not go through the plugin's i18n.
import { normalizePath, type App } from "obsidian";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliNumberParam, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import type { CategoryNode } from "../core/aggregator/category";
import { totalSaldo } from "../core/aggregator/saldo";
import { loadCategorizerRules } from "./categorizer-rules/loader";
import { checkRulePattern } from "./categorizer-rules/check";
import { createCategorizerRule } from "./categorizer-rules/writer";
import { splitList } from "../../../kit/split-list";
import { kontoTyp } from "../core/accounts/kontoTyp";
import { daysInMonth } from "../core/dates";
import { ConfigError } from "../core/errors";
import { Money, MONEY_SCALE, roundToCents } from "../core/money";
import type { LedgerDiagnostics, LedgerParseResult } from "../core/parser/ledger";
import { resolveFinancePaths, type ResolvedFinancePaths } from "./state/financePaths";
import type { PluginData } from "./types/plugin-data";
import { transactionsInRange } from "../core/views/dateRange";
import { categoryTree, tbcTriage, type CategoryKind } from "../core/views/helpers";
import { loadKontenplan } from "./views/kontenplan";
import { previewCsv } from "../core/import/preview";
import type { KontenConfig, KontoSpec } from "../core/config/konten";
import { loadKontenFromVault } from "./kontenSource";
import { ObsidianVaultPort } from "./vault-port";
import { recordingVault } from "./recordingVault";
import { rebuildAndRecord, type RebuildOptions } from "./rebuild";
import { deletePreset, loadPresets, savePreset } from "./state/filterState";
import { isInFolder } from "../../../kit/folder-scope";
import { baseName } from "../../../kit/rel-path";
import { errorMessage } from "../../../kit/error-message";
import { vaultDirname } from "../../../kit/vault-path";
import { readAccountBalances, readJournal } from "./ledgerReads";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 1000;

/** What `finance-ledger:status` shows: whether there is a finance folder (not which), the last rebuild and the display settings. */
export function cliState(data: PluginData): Record<string, unknown> {
  return {
    finance_folder_set: data.financeRoot.trim() !== "",
    last_reimport: cliStateText(data.lastReimportTimestamp ?? "never"),
    rules_added_since_reimport: data.rulesAddedSinceReimport,
    sign_mode: cliStateText(data.signMode),
    color_scheme: cliStateText(data.colorScheme),
    rules_folder: data.financeRoot.trim() === "" ? "not set" : cliStateText(resolveFinancePaths(data).rulesFolder),
    ledger_folder: data.financeRoot.trim() === "" ? "not set" : cliStateText(vaultDirname(resolveFinancePaths(data).journal)),
  };
}

function configured(paths: ResolvedFinancePaths): ResolvedFinancePaths {
  if (paths.isConfigured) return paths;
  throw new CliActionError("refused", "no finance folder is set", "Set the finance folder in the settings of the plugin.");
}

const noJournal = (paths: ResolvedFinancePaths): CliActionError =>
  new CliActionError("not-found", `no readable journal at ${paths.journal}`, "Rebuild the journal from the CSV files in the app first.");

async function journalOf(app: App, paths: ResolvedFinancePaths): Promise<LedgerParseResult> {
  const journal = await readJournal(app, paths.journal);
  if (!journal) throw noJournal(paths);
  return journal;
}

const limitOf = (call: CliCall): number => cliNumberParam(call.values, "limit", { fallback: DEFAULT_LIMIT, min: 1, max: MAX_LIMIT, whole: true });

/** Raw amounts, in the sign of the journal: the display settings of the plugin are not applied. */
const cents = (value: number): number => roundToCents(new Money(value)).toNumber();
const eur = (value: number): string => `${new Money(value).toFixed(MONEY_SCALE)} EUR`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const shownOf = (shown: number, total: number): string => (shown < total ? ` (the first ${shown}; raise limit= for more)` : "");

/** The findings of the parser as counts; the lines themselves stay in the app, which shows them in its banner. */
function findings(d: LedgerDiagnostics): { data: Record<string, number>; details: string[] } {
  const data = { skipped_lines: d.skippedLines.length, unbalanced: d.unbalanced.length, suspicious_amounts: d.suspiciousAmounts.length };
  const any = Object.values(data).some((n) => n > 0);
  return {
    data,
    details: any ? [`journal findings: ${data.skipped_lines} skipped lines, ${data.unbalanced} unbalanced, ${data.suspicious_amounts} suspicious amounts`] : [],
  };
}

async function tbc(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const journal = await journalOf(call.app, paths);
  const rules = loadCategorizerRules(call.app);
  const triage = tbcTriage(journal.transactions, [...rules.counterpartyRules, ...rules.paypalRules]);
  const rows = triage.groups.slice(0, limit).map((g) => ({ counterparty: g.counterparty, transactions: g.transactions.length, amount_eur: cents(g.amountEur) }));
  const found = findings(journal.diagnostics);
  return {
    summary: `Journal ${paths.journal}: ${plural(triage.groups.length, "counterparty", "counterparties")} without a rule, `
      + `${plural(triage.transactionCount, "transaction")}, ${eur(triage.totalEur)}${shownOf(rows.length, triage.groups.length)}.`,
    details: [...rows.map((r) => `${r.counterparty}: ${plural(r.transactions, "transaction")}, ${eur(r.amount_eur)}`), ...found.details],
    effect: "none",
    data: {
      journal: paths.journal, counterparty_count: triage.groups.length, transaction_count: triage.transactionCount,
      total_eur: cents(triage.totalEur), limit, counterparties: rows, diagnostics: found.data,
    },
  };
}

async function balances(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const read = await readAccountBalances(call.app, paths);
  if (!read) throw noJournal(paths);
  const total = totalSaldo(read.saldos);
  const rows = read.saldos.slice(0, limit).map((s) => ({
    account: s.account, balance_eur: s.saldoEur, has_opening_balance: s.hasOpeningBalance, as_of: s.standAm,
    postings: s.postingCount, last_date: s.lastDate || null,
  }));
  const found = findings(read.diagnostics);
  return {
    summary: `Journal ${paths.journal}: ${plural(read.saldos.length, "asset account")}, total ${eur(total)}${shownOf(rows.length, read.saldos.length)}.`,
    details: [
      ...rows.map((r) => `${r.account}: ${eur(r.balance_eur)} (${r.has_opening_balance ? `opening balance of ${r.as_of ?? "unknown date"}` : "no opening balance, movement only"})`),
      ...found.details,
    ],
    effect: "none",
    data: { journal: paths.journal, account_count: read.saldos.length, total_eur: total, limit, accounts: rows, diagnostics: found.data },
  };
}

function dateParam(call: CliCall, name: "from" | "to"): string {
  const raw = call.values[name];
  if (raw === undefined) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const [year, month, day] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  if (m && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)) return raw;
  throw new CliActionError("usage", `parameter "${name}" has to be a date as YYYY-MM-DD`);
}

function kindParam(call: CliCall): CategoryKind {
  const raw = call.values.kind ?? "expense";
  if (raw === "expense" || raw === "income" || raw === "all") return raw;
  throw new CliActionError("usage", 'parameter "kind" has to be expense, income or all');
}

/** The tree as rows, parents before their children, in the order of the view. */
function categoryRows(nodes: readonly CategoryNode[]): Array<{ category: string; level: number; amount_eur: number; postings: number; share_percent: number }> {
  return nodes.flatMap((n) => [
    { category: n.account, level: n.level, amount_eur: n.totalEur, postings: n.postingCount, share_percent: Math.round(n.percentOfTotal * 10) / 10 },
    ...categoryRows(n.children ?? []),
  ]);
}

async function categories(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const kind = kindParam(call);
  const range = { from: dateParam(call, "from"), to: dateParam(call, "to") };
  if (range.from && range.to && range.from > range.to) throw new CliActionError("usage", '"from" lies after "to"');
  const journal = await journalOf(call.app, paths);
  const plan = await loadKontenplan(call.app, paths.accounts);
  const inRange = transactionsInRange(journal.transactions, range);
  const all = categoryRows(categoryTree(inRange, plan, kind));
  const rows = all.slice(0, limit);
  const found = findings(journal.diagnostics);
  const span = range.from || range.to ? `from ${range.from || "the start"} to ${range.to || "the end"}` : "all dates";
  return {
    summary: `Journal ${paths.journal}, ${span}, kind ${kind}: ${plural(all.length, "category row")} from ${plural(inRange.length, "transaction")}${shownOf(rows.length, all.length)}.`,
    details: [
      ...rows.map((r) => `${"  ".repeat(r.level)}${r.category}: ${eur(r.amount_eur)}, ${plural(r.postings, "posting")}, ${r.share_percent} %`),
      ...found.details,
    ],
    effect: "none",
    data: {
      journal: paths.journal, kind, from: range.from || null, to: range.to || null, transaction_count: inRange.length,
      row_count: all.length, limit, categories: rows, diagnostics: found.data,
    },
  };
}

/** The postings, newest first. `account=` names an account with everything under it (`:` as in the journal, not a bare text start). */
async function postings(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const range = { from: dateParam(call, "from"), to: dateParam(call, "to") };
  if (range.from && range.to && range.from > range.to) throw new CliActionError("usage", '"from" lies after "to"');
  const account = (call.values.account ?? "").trim().replace(/:$/, "");
  const who = (call.values.counterparty ?? "").trim().toLowerCase();
  const journal = await journalOf(call.app, paths);
  const all = transactionsInRange(journal.transactions, range)
    .filter((tx) => !who || tx.counterparty.toLowerCase().includes(who))
    .flatMap((tx) => tx.postings
      .filter((p) => !account || p.account === account || p.account.startsWith(`${account}:`))
      .map((p) => ({ date: tx.date, counterparty: tx.counterparty, account: p.account, amount_eur: cents(p.amountEur), to_classify: tx.tags.includes("tbc") })))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const rows = all.slice(0, limit);
  const found = findings(journal.diagnostics);
  return {
    summary: `Journal ${paths.journal}: ${plural(all.length, "posting")}${shownOf(rows.length, all.length)}.`,
    details: [...rows.map((r) => `${r.date} ${r.counterparty}: ${r.account} ${eur(r.amount_eur)}`), ...found.details],
    effect: "none",
    data: { journal: paths.journal, posting_count: all.length, limit, postings: rows, diagnostics: found.data },
  };
}

async function accounts(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const journal = await journalOf(call.app, paths);
  const plan = await loadKontenplan(call.app, paths.accounts);
  const counts = new Map<string, number>();
  for (const tx of journal.transactions) for (const p of tx.postings) counts.set(p.account, (counts.get(p.account) ?? 0) + 1);
  const all = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([account, n]) => ({ account, type: kontoTyp(account, plan) ?? null, postings: n }));
  const rows = all.slice(0, limit);
  const found = findings(journal.diagnostics);
  return {
    summary: `Journal ${paths.journal}: ${plural(all.length, "account")} with postings${shownOf(rows.length, all.length)}.`,
    details: [...rows.map((r) => `${r.account} (${r.type ?? "no type"}): ${plural(r.postings, "posting")}`), ...found.details],
    effect: "none",
    data: { journal: paths.journal, account_count: all.length, limit, accounts: rows, diagnostics: found.data },
  };
}

type PatternType = "substring" | "paypal-sub";

function patternParams(call: CliCall): { pattern: string; type: PatternType } {
  const pattern = (call.values.pattern ?? "").trim();
  if (!pattern) throw new CliActionError("usage", 'parameter "pattern" is empty');
  const type = call.values.type ?? "substring";
  if (type !== "substring" && type !== "paypal-sub") throw new CliActionError("usage", 'parameter "type" has to be substring or paypal-sub');
  return { pattern, type };
}

/** What the dialog checks before it lets the user save, and with what it would save: `blockers` are its two locks. */
async function checkedRule(paths: ResolvedFinancePaths, call: CliCall) {
  const { pattern, type } = patternParams(call);
  const journal = await journalOf(call.app, paths);
  const rules = loadCategorizerRules(call.app);
  const check = checkRulePattern(
    pattern, type, journal.transactions, rules,
    (slug) => call.app.vault.getAbstractFileByPath(`${paths.rulesFolder}/${slug}.md`) !== null,
  );
  const note = `${paths.rulesFolder}/${check.slug}.md`;
  const blockers = [
    ...(check.noteExists ? [`a note ${note} exists`] : []),
    ...(check.patternTaken ? ["a rule already has this pattern or alias"] : []),
  ];
  return { pattern, type, journal, rules, check, note, blockers };
}

async function ruleCheck(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const { pattern, type, journal, check, note, blockers } = await checkedRule(paths, call);
  const savable = blockers.length === 0;
  const found = findings(journal.diagnostics);
  return {
    summary: `Pattern "${pattern.replace(/\s+/g, " ")}" (${type}) matches ${plural(check.openMatches, "transaction")} still to classify and `
      + `${check.classifiedMatches} classified already in journal ${paths.journal}; `
      + (savable ? `a rule could be saved as ${note}.` : `the app would not save it: ${blockers.join(", ")}.`),
    details: found.details,
    effect: "none",
    data: {
      pattern, type, journal: paths.journal, open_matches: check.openMatches, classified_matches: check.classifiedMatches,
      note, note_exists: check.noteExists, pattern_taken: check.patternTaken, savable, diagnostics: found.data,
    },
  };
}

/** `createCategorizerRule` itself locks nothing (it numbers a taken name and reports conflicts after writing), so the locks of the dialog are held here. */
async function ruleCreate(paths: ResolvedFinancePaths, call: CliCall, write: boolean, created?: () => Promise<void>): Promise<CliOutcome> {
  const account = (call.values.account ?? "").trim();
  if (!account || /[\r\n]/.test(account)) throw new CliActionError("usage", 'parameter "account" has to be one ledger account');
  const { pattern, type, rules, check, note, blockers } = await checkedRule(paths, call);
  if (blockers.length > 0) throw new CliActionError("refused", `the app would not save this rule: ${blockers.join(", ")}`, "Check the pattern with rule-check.");
  let path = note;
  if (write) {
    const made = await createCategorizerRule(
      call.app, paths.rulesFolder,
      { pattern, patternType: type, ledgerAccount: account, tags: splitList(call.values.tags ?? "") },
      rules, { snapshot: true },
    );
    path = made.file.path;
    await created?.();
  }
  return {
    summary: `Rule ${path} for "${pattern.replace(/\s+/g, " ")}" (${type}) to ${account} ${write ? "created" : "would be created"}; `
      + `it matches ${plural(check.openMatches, "transaction")} still to classify and ${check.classifiedMatches} classified already. The journal follows with the next rebuild.`,
    effect: "created",
    paths: [path],
    data: { pattern, type, account, note: path, open_matches: check.openMatches, classified_matches: check.classifiedMatches },
  };
}

function kontoOf(konten: KontenConfig, wanted: string): KontoSpec {
  const key = wanted.toLowerCase().replace(/\s+/g, "");
  const found = konten.konten.find((k) => [k.id, k.iban, k.ledgerAccount, ...k.aliases].some((v) => v.toLowerCase().replace(/\s+/g, "") === key));
  if (found) return found;
  throw new CliActionError("not-found", "no account of the account file matches parameter \"account\"", `Known ids: ${konten.konten.map((k) => k.id).join(", ")}.`);
}

/** The preview of the import dialog for a CSV that lies in the finance folder: how many of its postings are new. */
async function csvCheck(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const given = (call.values.csv ?? "").trim();
  const wanted = (call.values.account ?? "").trim();
  if (!given) throw new CliActionError("usage", 'parameter "csv" is empty');
  if (!wanted) throw new CliActionError("usage", 'parameter "account" is empty');
  const path = normalizePath(given);
  if (!/\.csv$/i.test(path) || path.split("/").includes("..") || !isInFolder(path, paths.root)) {
    throw new CliActionError("refused", "parameter \"csv\" has to name a CSV file in the finance folder", "Put the file into the finance folder first.");
  }
  const vault = new ObsidianVaultPort(call.app);
  if (!(await vault.exists(path))) throw new CliActionError("not-found", `no file at ${path}`);
  let konten: KontenConfig;
  try {
    konten = await loadKontenFromVault(vault, paths.kontenFile);
  } catch (e) {
    throw new CliActionError("refused", errorMessage(e));
  }
  const konto = kontoOf(konten, wanted);
  const found = await previewCsv({ vault, umsatzDir: paths.umsatzDir, incoming: { name: baseName(path), bytes: await vault.readBinary(path) }, konto, konten });
  const span = found.dateRange ? `, ${found.dateRange.first} to ${found.dateRange.last}` : "";
  return {
    summary: `${path} for account ${found.kontoMatch}: ${plural(found.neu, "new posting")}, ${found.duplikate} already there${span}.`,
    details: found.warnings,
    effect: "none",
    data: {
      csv: path, account: found.kontoMatch, new: found.neu, duplicates: found.duplikate,
      from: found.dateRange?.first ?? null, to: found.dateRange?.last ?? null, warnings: found.warnings,
    },
  };
}

/** The command "rebuild journal". The dry run reads everything and keeps what it would write in memory, so it names what would change. */
async function rebuild(paths: ResolvedFinancePaths, call: CliCall, write: boolean, accessor: RebuildOptions["accessor"]): Promise<CliOutcome> {
  const recording = recordingVault(new ObsidianVaultPort(call.app), { keep: write });
  const dry: RebuildOptions["accessor"] = { loadData: accessor.loadData, saveData: () => Promise.resolve() };
  let result;
  try {
    result = await rebuildAndRecord({ app: call.app, paths, accessor: write ? accessor : dry, vault: recording.port });
  } catch (e) {
    // A ConfigError comes before the first write.
    if (e instanceof ConfigError) throw new CliActionError("refused", e.message);
    throw e;
  }
  if (result.files.length === 0) throw new CliActionError("not-found", `no CSV files in ${paths.umsatzDir}`);
  const created = recording.created();
  const changed = recording.changed();
  const effect = created.length + changed.length === 0 ? "unchanged" : changed.length > 0 ? "changed" : "created";
  // Only the ledger files are named: the notes carry the names of payees. The contract wants a path for every change, so a run that
  // touched notes only names the finance folder.
  const folder = vaultDirname(paths.journal);
  const ledgerFiles = [...created, ...changed].filter((p) => vaultDirname(p) === folder).sort();
  const named = ledgerFiles.length > 0 || effect === "unchanged" ? ledgerFiles : [paths.root];
  return {
    summary: `${write ? "Rebuilt" : "Would rebuild"} the journal from ${plural(result.files.length, "CSV file")}: ${plural(result.transactionCount, "transaction")}, `
      + `${result.unkategorisiert} still to classify; ${plural(created.length, "file")} ${write ? "created" : "to create"}, ${changed.length} ${write ? "changed" : "to change"}.`,
    effect,
    paths: named,
    data: {
      csv_files: result.files.length, transactions: result.transactionCount, duplicates_skipped: result.duplicatesSkipped,
      to_classify: result.unkategorisiert, files_created: created.length, files_changed: changed.length,
      incomplete_rules: result.incompleteRules.length,
    },
  };
}

function presetName(call: CliCall): string {
  const name = (call.values.name ?? "").trim();
  if (!name || /[\r\n]/.test(name)) throw new CliActionError("usage", 'parameter "name" has to be one line of text');
  return name;
}

function presetSave(call: CliCall, write: boolean): CliOutcome {
  const name = presetName(call);
  const state = {
    dateFrom: dateParam(call, "from"), dateTo: dateParam(call, "to"), counterparty: (call.values.counterparty ?? "").trim(),
    account: (call.values.account ?? "").trim(), tags: (call.values.tags ?? "").trim(),
  };
  const old = loadPresets(call.app).find((p) => p.name === name);
  const same = old !== undefined && (Object.keys(state) as Array<keyof typeof state>).every((k) => old.state[k] === state[k]);
  const effect = same ? "unchanged" : old ? "changed" : "created";
  // A saved preset has no history: replacing it needs a word of its own.
  if (write && old && !same && call.values.replace !== "yes") throw new CliActionError("refused", `a preset "${name}" exists with other values; add replace=yes to replace it`);
  if (write && !same) savePreset(name, state, call.app);
  return {
    summary: `Filter preset "${name}" ${same ? "is saved like this already" : `${write ? "" : "would be "}${effect === "created" ? "created" : "replaced"}`} (on this device).`,
    effect,
    data: { name, filter: state },
  };
}

function presetDelete(call: CliCall, write: boolean): CliOutcome {
  const name = presetName(call);
  const all = loadPresets(call.app);
  if (!all.some((p) => p.name === name)) throw new CliActionError("not-found", `no filter preset "${name}" on this device`);
  if (write) deletePreset(name, call.app);
  return { summary: `Filter preset "${name}" ${write ? "deleted" : "would be deleted"} (on this device).`, effect: "deleted", data: { name } };
}

const LIMIT_PARAM = { name: "limit", value: "<n>", description: `Rows to return, ${DEFAULT_LIMIT} without it, at most ${MAX_LIMIT}.` };

/** The actions of this plugin. `paths` is read once per call; `ruleCreated` counts the rule like the tab "To classify" does. */
export function financeCliActions(paths: () => ResolvedFinancePaths, ruleCreated?: () => Promise<void>, accessor?: RebuildOptions["accessor"]): CliAction[] {
  /** Two calls of the CLI run side by side; two rebuilds must not. */
  let rebuilding = false;
  const rebuildOnce = async (call: CliCall, data: RebuildOptions["accessor"]): Promise<CliOutcome> => {
    if (rebuilding) throw new CliActionError("refused", "a rebuild is under way");
    rebuilding = true;
    try {
      return await rebuild(configured(paths()), call, true, data);
    } finally {
      rebuilding = false;
    }
  };
  const rebuildActions: CliAction[] = accessor ? [{
    name: "rebuild",
    description: "Rebuild the journal and the generated notes from the CSV files, like the command in the app. Overwrites them.",
    writes: true,
    dryRun: true,
    confirm: "overwrite",
    writesTo: { description: "The ledger files and the generated notes in the finance folder.", state: "ledger_folder" },
    preview: (call) => rebuild(configured(paths()), call, false, accessor),
    run: (call) => rebuildOnce(call, accessor),
  }] : [];
  return [
    {
      name: "tbc",
      description: "List the counterparties of the journal that no categorization rule covers yet, with number and sum of their transactions.",
      writes: false,
      params: [LIMIT_PARAM],
      run: (call) => tbc(configured(paths()), call),
    },
    {
      name: "balances",
      description: "List the balances of the asset accounts: opening balance plus the movement since its date.",
      writes: false,
      params: [LIMIT_PARAM],
      run: (call) => balances(configured(paths()), call),
    },
    {
      name: "categories",
      description: "Sum the postings per category, as rows with parents before their children. Amounts carry the sign of the journal.",
      writes: false,
      params: [
        { name: "from", value: "<YYYY-MM-DD>", description: "First date, included." },
        { name: "to", value: "<YYYY-MM-DD>", description: "Last date, included." },
        { name: "kind", value: "<expense|income|all>", description: "Account type, expense without it." },
        LIMIT_PARAM,
      ],
      run: (call) => categories(configured(paths()), call),
    },
    {
      name: "rule-check",
      description: "Preview a categorization rule: how many postings the pattern matches and whether the app would save it. Creates nothing.",
      writes: false,
      params: [
        { name: "pattern", value: "<text>", description: "Text to look for in the counterparty.", required: true },
        { name: "type", value: "<substring|paypal-sub>", description: "Pattern type of the rule, substring without it." },
      ],
      run: (call) => ruleCheck(configured(paths()), call),
    },
    {
      name: "postings",
      description: "List the postings of the journal, newest first. Amounts carry the sign of the journal.",
      writes: false,
      params: [
        { name: "account", value: "<account>", description: "Only this account and the accounts under it." },
        { name: "counterparty", value: "<part>", description: "Only counterparties containing this, ignoring case." },
        { name: "from", value: "<YYYY-MM-DD>", description: "First date, included." },
        { name: "to", value: "<YYYY-MM-DD>", description: "Last date, included." },
        LIMIT_PARAM,
      ],
      run: (call) => postings(configured(paths()), call),
    },
    {
      name: "accounts",
      description: "List the accounts that have postings in the journal, with their type and the number of postings.",
      writes: false,
      params: [LIMIT_PARAM],
      run: (call) => accounts(configured(paths()), call),
    },
    {
      name: "rule-create",
      description: "Create a categorization rule note, with a snapshot that the app can undo. Refused where the dialog would not save it.",
      writes: true,
      dryRun: true,
      writesTo: { description: "A new note in the rules folder of the finance folder.", state: "rules_folder" },
      params: [
        { name: "pattern", value: "<text>", description: "Text to look for in the counterparty.", required: true },
        { name: "account", value: "<account>", description: "Ledger account the matches go to.", required: true },
        { name: "type", value: "<substring|paypal-sub>", description: "Pattern type of the rule, substring without it." },
        { name: "tags", value: "<a,b>", description: "Tags, separated by commas." },
      ],
      preview: (call) => ruleCreate(configured(paths()), call, false),
      run: (call) => ruleCreate(configured(paths()), call, true, ruleCreated),
    },
    {
      name: "csv-check",
      description: "Check a bank CSV in the finance folder against the CSV files already imported: how many postings are new. Writes nothing.",
      writes: false,
      params: [
        { name: "csv", value: "<path>", description: "Vault path of the CSV file, inside the finance folder.", required: true },
        { name: "account", value: "<id>", description: "Account of the account file the CSV belongs to.", required: true },
      ],
      run: (call) => csvCheck(configured(paths()), call),
    },
    {
      name: "filter-preset-save",
      description: "Save a filter preset of the postings tab on this device. A preset of the same name with other values is replaced only with replace=yes.",
      writes: true,
      dryRun: true,
      stateOnly: true,
      params: [
        { name: "name", value: "<name>", description: "Name of the preset.", required: true },
        { name: "from", value: "<YYYY-MM-DD>", description: "First date of the filter." },
        { name: "to", value: "<YYYY-MM-DD>", description: "Last date of the filter." },
        { name: "counterparty", value: "<text>", description: "Counterparty filter." },
        { name: "account", value: "<account>", description: "Account filter." },
        { name: "tags", value: "<text>", description: "Tag filter." },
        { name: "replace", value: "yes", description: "Replace a preset of the same name that has other values." },
      ],
      preview: (call) => presetSave(call, false),
      run: (call) => presetSave(call, true),
    },
    {
      name: "filter-preset-delete",
      description: "Delete a filter preset of the postings tab on this device.",
      writes: true,
      dryRun: true,
      stateOnly: true,
      confirm: "delete",
      params: [{ name: "name", value: "<name>", description: "Name of the preset.", required: true }],
      preview: (call) => presetDelete(call, false),
      run: (call) => presetDelete(call, true),
    },
    ...rebuildActions,
  ];
}
