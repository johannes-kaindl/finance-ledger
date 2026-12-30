// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/core/aggregator/withoutAccount.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Buchungen, zu deren Kontonummer der Import in `konten.yaml` kein aktives Konto fand. Sie liegen auf dem Sammelkonto für unbekannte
// Umbuchungen und fehlen im Saldo ihres Kontos. Ablesbar am Journal: das eigene Konto einer Buchung steht dort in der ersten Zeile.
import { normalizeWurzeln } from "../accounts/wurzeln";
import { activeKonten, type KontenConfig } from "../config/konten";
import { SAMMELKONTO_UNBEKANNT, ledgerUnbekannteSelbstbewegung } from "../import/categorize";
import type { Transaction } from "../parser/ledger";

export interface WithoutAccount {
	/** Name des Sammelkontos im Journal. */
	ledger: string;
	count: number;
	/** Ein Konto trägt seine Nummer mit Leerzeichen und kommt im Journal nicht vor: Der Import bis 0.171.2 fand es nicht, ein Neuaufbau genügt. */
	spaces: boolean;
}

/** Vorprüfung ohne `konten.yaml`, damit ein Journal ohne solche Buchungen die Datei nicht lesen lässt. */
export function mayLackAccounts(transactions: readonly Transaction[]): boolean {
	return transactions.some((tx) => tx.postings[0]?.account.endsWith(`:${SAMMELKONTO_UNBEKANNT}`) === true);
}

export function withoutAccount(transactions: readonly Transaction[], cfg: KontenConfig): WithoutAccount | null {
	const ledger = ledgerUnbekannteSelbstbewegung(normalizeWurzeln(cfg.wurzeln));
	const eigene = transactions.map((tx) => tx.postings[0]?.account);
	const count = eigene.filter((account) => account === ledger).length;
	if (count === 0) return null;
	const belegt = new Set(eigene);
	return { ledger, count, spaces: activeKonten(cfg).some((k) => /\s/.test(k.iban) && !belegt.has(k.ledgerAccount)) };
}
