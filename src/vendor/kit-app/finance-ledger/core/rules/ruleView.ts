// vendored from obsidian-kit@0.127.0, src/apps/finance-ledger/core/rules/ruleView.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Was die Regel-Verwaltung über die Regel-Notizen wissen will: wer gewinnt je Buchung, was ein Zusammenführen und ein Konto-Umbenennen ändern.
 *
 * Rein: keine Dateien, kein Vault. Die Regeln kommen als `RuleNote` herein (`sourceFile` ist hier der Vault-Pfad, damit gleiche Dateinamen in
 * zwei Ordnern nicht ineinanderfallen), die Buchungen als Journal-Transaktionen.
 */

import { parsePaypalRecipient } from "../import/paypal";
import { buildRules, findMatchingRule, type CategorizerRules, type MatchRule, type RuleNote } from "../import/rules";
import type { Transaction } from "../parser/ledger";

/**
 * Die Vault-Regel, die für eine Journal-Buchung greift, mit derselben Weiche wie der Importer (`categorize`): Buchungen mit „paypal“ im Namen
 * gehen gegen die PayPal-Regeln und den Empfänger aus dem Verwendungszweck, alle anderen gegen die Empfänger-Regeln. Eigene Umbuchungen
 * (Tag `self-transfer`) laufen vor jeder Vault-Regel und zählen nicht.
 */
export function winningRule(rules: CategorizerRules, tx: Transaction): MatchRule | null {
	if (tx.tags.includes("self-transfer")) return null;
	const name = tx.counterparty.toLowerCase().trim();
	if (name.includes("paypal")) {
		const recipient = parsePaypalRecipient(tx.verwendungszweck);
		return recipient ? findMatchingRule(rules.paypal, recipient.toLowerCase()) : null;
	}
	return findMatchingRule(rules.counterparty, name);
}

/** Zahl der Buchungen je Regel-Notiz, in denen sie greift (die erste passende Regel in Importer-Reihenfolge gewinnt). */
export function ruleHits(notes: readonly RuleNote[], transactions: readonly Transaction[]): Map<string, number> {
	const hits = new Map<string, number>(notes.map((n) => [n.sourceFile, 0]));
	const rules = buildRules(notes);
	for (const tx of transactions) {
		const source = winningRule(rules, tx)?.source;
		if (source !== undefined) hits.set(source, (hits.get(source) ?? 0) + 1);
	}
	return hits;
}

/**
 * Die Alias-Liste des Ziels nach dem Zusammenführen: die bisherigen Aliase, dann das Muster der Quelle und deren Aliase. Der Importer vergleicht
 * ohne Groß-/Kleinschreibung, deshalb zählt ein Eintrag, der so schon Muster oder Alias des Ziels ist, nicht doppelt.
 */
export function mergedAliases(
	target: Pick<RuleNote, "pattern" | "aliases">,
	source: Pick<RuleNote, "pattern" | "aliases">,
): string[] {
	const seen = new Set<string>([target.pattern.toLowerCase()]);
	const out: string[] = [];
	for (const alias of [...target.aliases, source.pattern, ...source.aliases]) {
		const key = alias.toLowerCase();
		if (alias === "" || seen.has(key)) continue;
		seen.add(key);
		out.push(alias);
	}
	return out;
}

export interface MergeImpact {
	/** Buchungen, in denen heute die Quelle greift. */
	sourceHits: number;
	/** Davon: Konto bleibt gleich. */
	sameAccount: number;
	/** Davon: Konto wechselt auf das Konto des Ziels. */
	toTarget: number;
	/**
	 * Buchungen, die auf ein DRITTES Konto geraten: die Quelle übernimmt die Priorität des Ziels, dadurch kann eine Regel dazwischen jetzt früher
	 * oder später greifen. Auch Buchungen, in denen vorher eine ganz andere Regel griff, stehen hier.
	 */
	elsewhere: { counterparty: string; before: string | null; after: string | null }[];
	/** Tags der Quelle, die das Ziel nicht trägt: sie gehen nicht mit. */
	lostTags: string[];
}

/** Was ein Zusammenführen an den Journal-Buchungen ändert, gerechnet mit den Regeln vorher und nachher. */
export function mergeImpact(
	notes: readonly RuleNote[],
	sourceFile: string,
	targetFile: string,
	transactions: readonly Transaction[],
): MergeImpact {
	const source = notes.find((n) => n.sourceFile === sourceFile);
	const target = notes.find((n) => n.sourceFile === targetFile);
	if (!source || !target || source === target) throw new Error("mergeImpact: Quelle und Ziel müssen zwei vorhandene Regeln sein");
	const before = buildRules(notes);
	const after = buildRules(
		notes.filter((n) => n !== source).map((n) => (n === target ? { ...n, aliases: mergedAliases(target, source) } : n)),
	);
	const impact: MergeImpact = {
		sourceHits: 0,
		sameAccount: 0,
		toTarget: 0,
		elsewhere: [],
		lostTags: source.tags.filter((t) => !target.tags.includes(t)),
	};
	for (const tx of transactions) {
		const a = winningRule(before, tx);
		const b = winningRule(after, tx);
		const from = a?.ledgerAccount ?? null;
		const to = b?.ledgerAccount ?? null;
		const ofSource = a?.source === sourceFile;
		if (ofSource) impact.sourceHits++;
		if (from === to) {
			if (ofSource) impact.sameAccount++;
		} else if (ofSource && to === target.ledgerAccount) {
			impact.toTarget++;
		} else {
			impact.elsewhere.push({ counterparty: tx.counterparty, before: from, after: to });
		}
	}
	return impact;
}

export interface RenameImpact {
	/** Aktive Regeln mit genau diesem Konto. */
	active: number;
	/** Veraltete (`deprecated: true`) mit genau diesem Konto; sie werden mit umbenannt. */
	deprecated: number;
	/** Regeln auf einem Unterkonto davon; sie bleiben. */
	subAccounts: number;
}

export function renameImpact(rules: readonly { ledgerAccount: string; deprecated: boolean }[], account: string): RenameImpact {
	const impact: RenameImpact = { active: 0, deprecated: 0, subAccounts: 0 };
	for (const rule of rules) {
		if (rule.ledgerAccount === account) impact[rule.deprecated ? "deprecated" : "active"]++;
		else if (rule.ledgerAccount.startsWith(`${account}:`)) impact.subAccounts++;
	}
	return impact;
}

/** Regeln nach Konto gruppiert: Konten alphabetisch, je Gruppe in Importer-Reihenfolge (Priorität, dann Pfad). */
export function groupByAccount<R extends { ledgerAccount: string; priority: number; path: string }>(
	rules: readonly R[],
): { account: string; rules: R[] }[] {
	const groups = new Map<string, R[]>();
	for (const rule of rules) groups.set(rule.ledgerAccount, [...(groups.get(rule.ledgerAccount) ?? []), rule]);
	return [...groups.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([account, list]) => ({
			account,
			rules: list.sort((a, b) => a.priority - b.priority || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
		}));
}

/** Wie viele Journal-Buchungen mit den Regeln `after` ein anderes Konto bekämen als mit `before` (Vorschau vor dem Speichern einer Änderung). */
export function accountChanges(before: readonly RuleNote[], after: readonly RuleNote[], transactions: readonly Transaction[]): number {
	const a = buildRules(before);
	const b = buildRules(after);
	return transactions.filter((tx) => (winningRule(a, tx)?.ledgerAccount ?? null) !== (winningRule(b, tx)?.ledgerAccount ?? null)).length;
}
