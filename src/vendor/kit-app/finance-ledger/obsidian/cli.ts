// vendored from obsidian-kit@0.136.0, src/apps/finance-ledger/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`finance-ledger:<name>`), under the contract of the kit (`cli-actions`).
// All of them read. Each one translates parameters into the call the surface makes and the result into an answer; the work is in
// `ledgerReads.ts`, `views/helpers.ts` and `categorizer-rules/`. Every list of personal data is cut at `limit=`, and nothing is
// named that lies outside the finance folder. The answers are English and do not go through the plugin's i18n.
import type { App } from "obsidian";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliNumberParam, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import type { CategoryNode } from "../core/aggregator/category";
import { totalSaldo } from "../core/aggregator/saldo";
import { loadCategorizerRules } from "./categorizer-rules/loader";
import { checkRulePattern } from "./categorizer-rules/check";
import { daysInMonth } from "../core/dates";
import { Money, MONEY_SCALE, roundToCents } from "../core/money";
import type { LedgerDiagnostics, LedgerParseResult } from "../core/parser/ledger";
import type { ResolvedFinancePaths } from "./state/financePaths";
import type { PluginData } from "./types/plugin-data";
import { transactionsInRange } from "../core/views/dateRange";
import { categoryTree, tbcTriage, type CategoryKind } from "../core/views/helpers";
import { loadKontenplan } from "./views/kontenplan";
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

async function ruleCheck(paths: ResolvedFinancePaths, call: CliCall): Promise<CliOutcome> {
  const pattern = (call.values.pattern ?? "").trim();
  if (!pattern) throw new CliActionError("usage", 'parameter "pattern" is empty');
  const type = call.values.type ?? "substring";
  if (type !== "substring" && type !== "paypal-sub") throw new CliActionError("usage", 'parameter "type" has to be substring or paypal-sub');
  const journal = await journalOf(call.app, paths);
  const check = checkRulePattern(
    pattern, type, journal.transactions, loadCategorizerRules(call.app),
    (slug) => call.app.vault.getAbstractFileByPath(`${paths.rulesFolder}/${slug}.md`) !== null,
  );
  const note = `${paths.rulesFolder}/${check.slug}.md`;
  const savable = !check.noteExists && !check.patternTaken;
  const found = findings(journal.diagnostics);
  const blockers = [
    ...(check.noteExists ? [`a note ${note} exists`] : []),
    ...(check.patternTaken ? ["a rule already has this pattern or alias"] : []),
  ];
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

const LIMIT_PARAM = { name: "limit", value: "<n>", description: `Rows to return, ${DEFAULT_LIMIT} without it, at most ${MAX_LIMIT}.` };

/** The actions of this plugin. `paths` is read once per call. */
export function financeCliActions(paths: () => ResolvedFinancePaths): CliAction[] {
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
  ];
}
