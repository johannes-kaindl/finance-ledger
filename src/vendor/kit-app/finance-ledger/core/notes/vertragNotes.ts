// vendored from obsidian-kit@0.171.1, src/apps/finance-ledger/core/notes/vertragNotes.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Vertrags-Notizen — je wiederkehrender Zahlung eine Notiz.
 *
 * Portiert aus `output/vertraege.py`. Die Eigentumsgrenze liegt hier anders als
 * bei den Konto-Notizen, und zwar bewusst: der Importer **schätzt** Betrag,
 * Rhythmus und nächste Zahlung aus den Buchungen, aber der Nutzer kennt den
 * echten Vertrag. Deshalb wird das Frontmatter einer bestehenden Notiz gar
 * nicht angefasst — nur der Marker-Block. Wer `betrag_eur` korrigiert, weil die
 * Preiserhöhung schon im Brief steht, soll das nicht beim nächsten Import
 * wieder verlieren. Beim erstmaligen Anlegen sind die Schätzwerte dagegen das
 * Beste, was da ist.
 */

import type { ImporterContext } from "../config/context";
import type { VertragSpec } from "../config/vertraege";
import { addDays, daysBetween } from "../../../../kit/iso-date";
import type { IsoDate } from "../dates";
import type { CategorizedTx } from "../import/journal";
import { Money, MONEY_SCALE, ZERO, type MoneyValue } from "../money";
import { wrapCallout } from "../../../../kit/callout";
import { assembleBody, replaceAutoSection } from "./markers";
import type { NotePlan } from "./kontoNotes";
import { renderMermaidBar } from "./render";
import { sepaText } from "../../../../kit/sepa-text";
import { mandatsSlug } from "./slug";
import { monatsberichtWikilink } from "./wikilinks";
import { quoteScalar } from "../../../../kit/frontmatter";
import { neutralizeCellText } from "../../../../kit/markdown-table";

/** Wie viele Buchungen die Stichprobe höchstens zeigt. */
export const MAX_SAMPLE_TX = 10;

/** Unter zwei Buchungen ist nichts „wiederkehrend" — dann entsteht keine Notiz. */
export const MIN_BUCHUNGEN = 2;

export type Rhythmus =
	| "monatlich"
	| "quartalsweise"
	| "halbjährlich"
	| "jährlich";

/** Tage bis zur nächsten Fälligkeit je Rhythmus. */
const DELTA_DAYS: Record<Rhythmus, number> = {
	monatlich: 30,
	quartalsweise: 91,
	"halbjährlich": 183,
	"jährlich": 365,
};

/** Muster, aus denen sich eine Vertragsnummer im Verwendungszweck lesen lässt. */
const VERTRAGSNUMMER_PATTERNS = [
	/Vertragskonto\s+(\S+)/,
	/Vertragsnummer\s+(\S+)/,
	/Kunden-?Nr\.?\s+(\S+)/,
	/Mandatsref\s+(\S+)/,
];

const USER_DEFAULT =
	"## 📌 Notizen\n\n" +
	"_Eigene Anmerkungen zu diesem Vertrag (Bedingungen / Kündigungs-Workflow / " +
	"Vergleichsangebote) — wird bei Re-Run NICHT überschrieben._\n";

export interface VertragPlan {
	plans: NotePlan[];
	/** Verträge ohne genug Buchungen, mit Begründung. */
	skipped: string[];
}

/**
 * Baut für jeden Vertrag mit genug Buchungen den zu schreibenden Text.
 *
 * Zugeordnet wird über Kategorie **und** Konto: derselbe Anbieter kann von zwei
 * Konten abbuchen, und das sind dann zwei Verträge.
 */
export function planVertragNotes(
	ctx: ImporterContext,
	vertraege: readonly VertragSpec[],
	categorized: readonly CategorizedTx[],
	existing: Readonly<Record<string, string>>,
): VertragPlan {
	const plans: NotePlan[] = [];
	const skipped: string[] = [];

	for (const spec of vertraege) {
		const iban = ctx.ibanById.get(spec.abbuchtVonKonto) ?? spec.abbuchtVonKonto;
		const matching = categorized.filter(
			(c) =>
				c.result.gegenAccount === spec.ledgerKategorie &&
				c.tx.accountIban === iban,
		);
		if (matching.length < MIN_BUCHUNGEN) {
			skipped.push(
				`${spec.filename} (nur ${matching.length} Buchung(en) gefunden)`,
			);
			continue;
		}

		const path = `${ctx.notesPrefix}/${ctx.folders.vertraege}/${spec.filename}`;
		const vorhanden = existing[path];
		plans.push({
			path,
			existed: vorhanden !== undefined,
			content:
				vorhanden === undefined
					? renderVertragNote(ctx, spec, matching)
					: replaceAutoSection(vorhanden, autoSection(ctx, matching), USER_DEFAULT),
		});
	}

	return { plans, skipped };
}

/** Median einer Betragsliste, auf Cent gerundet. */
export function median(amounts: readonly MoneyValue[]): MoneyValue {
	if (amounts.length === 0) {
		return ZERO;
	}
	const sorted = [...amounts].sort((a, b) => a.comparedTo(b));
	const mid = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) {
		return sorted[mid] ?? new Money(0);
	}
	const low = sorted[mid - 1] ?? new Money(0);
	const high = sorted[mid] ?? new Money(0);
	return low.plus(high).div(2).toDecimalPlaces(MONEY_SCALE);
}

/**
 * Schätzt den Rhythmus aus Anzahl und Zeitspanne.
 *
 * Der Teiler 30,5 ist die mittlere Monatslänge — die Schätzung soll robust
 * gegen einen Februar sein, nicht kalendergenau.
 */
export function detectRhythmus(count: number, spanDays: number): Rhythmus {
	if (count <= 1) {
		if (spanDays >= 300) {
			return "jährlich";
		}
		return spanDays >= 150 ? "halbjährlich" : "monatlich";
	}
	if (spanDays < 30) {
		return "monatlich";
	}
	const frequency = count / (spanDays / 30.5);
	if (frequency >= 0.7) {
		return "monatlich";
	}
	if (frequency >= 0.2) {
		return "quartalsweise";
	}
	return frequency >= 0.07 ? "halbjährlich" : "jährlich";
}

/** Letzte Zahlung plus Rhythmus-Abstand. */
export function naechsteZahlung(last: IsoDate, rhythmus: Rhythmus): IsoDate {
	return addDays(last, DELTA_DAYS[rhythmus]);
}

/** Eine IBAN (zwei Buchstaben, zwei Ziffern, 11 bis 30 Zeichen), auch mit Leerzeichen geschrieben. */
const IBAN_FORM = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/**
 * Vertragsnummer aus den Buchungen.
 *
 * Die Mandatsreferenz ist die verlässlichste Quelle und hat deshalb Vorrang vor
 * allem, was sich aus dem Verwendungszweck herauslesen lässt. Eine IBAN ist keine: Bausparkassen tragen die IBAN des Zahlers
 * als Mandatsreferenz ein (gemessen Welle 34 am Bestand), sie stand als Aktenzeichen in der Notiz.
 * Die echte Nummer steht dort im Verwendungszweck ohne Stichwort, davor ein Muster zu raten wäre bei einem Vertrag geraten.
 */
export function extractVertragsnummer(
	matching: readonly CategorizedTx[],
): string | null {
	for (const { tx } of matching) {
		if (tx.mandatsreferenz !== "" && !IBAN_FORM.test(tx.mandatsreferenz.replace(/\s+/g, "").toUpperCase())) {
			return tx.mandatsreferenz;
		}
	}
	for (const { tx } of matching) {
		for (const pattern of VERTRAGSNUMMER_PATTERNS) {
			const match = pattern.exec(tx.verwendungszweck);
			if (match?.[1] !== undefined) {
				return match[1];
			}
		}
	}
	return null;
}

/** Eine neue Vertrags-Notiz von Grund auf. */
function renderVertragNote(
	ctx: ImporterContext,
	spec: VertragSpec,
	matching: readonly CategorizedTx[],
): string {
	const betraege = matching.map(({ tx }) => tx.betrag.abs());
	const betrag = median(betraege);
	// Min/Max statt Sortieren: `at(-1)` liefert immer `| undefined`, und das hier
	// wegzubehaupten wäre eine Zusicherung ohne Deckung. Leer kann die Liste nicht
	// sein — darunter entsteht gar keine Notiz (MIN_BUCHUNGEN).
	const daten = matching.map(({ tx }) => tx.buchungstag);
	const erste = daten.reduce((a, b) => (b < a ? b : a));
	const letzte = daten.reduce((a, b) => (b > a ? b : a));
	const rhythmus = detectRhythmus(matching.length, daysBetween(erste, letzte));
	const gelesen = extractVertragsnummer(matching);
	// Die Nummer steht im Zeichensatz der SEPA-Referenzen, wie in der Mandats-Notiz.
	const nummer = gelesen === null ? null : sepaText(gelesen);
	const title = spec.filename.replace(/\.md$/, "");
	const heute = ctx.clock.today();
	const kontoName =
		ctx.ibanToFilename.get(
			ctx.ibanById.get(spec.abbuchtVonKonto) ?? spec.abbuchtVonKonto,
		) ?? spec.abbuchtVonKonto;
	const aliases = spec.aliases.map((a) => `  - ${a}`).join("\n");

	const frontmatter = `---
title: ${title}
type: 📄 Dokument
kategorie: vertrag
tags:
  - 🏗_Finanzplan
  - finanzen/vertrag
aliases:
${aliases}
bereich: 💰 Finanzen
${ctx.projektKey}:
  - ${quoteScalar(`[[${ctx.notesPrefix}/${ctx.projectNote}]]`)}
status: evergreen

vertragspartner: ${spec.vertragspartner}
aktenzeichen: ${nummer === null ? "null" : `"${nummer}"`}
vertrag_kategorie: ${spec.vertragKategorie}
vertrag_subkategorie: ${spec.vertragSubkategorie}
ledger_kategorie: "${spec.ledgerKategorie}"
betrag_eur: ${betrag.toFixed(MONEY_SCALE)}
rhythmus: ${rhythmus}
naechste_zahlung: ${naechsteZahlung(letzte, rhythmus)}
abbucht_von:
  - ${quoteScalar(`[[${ctx.notesPrefix}/${ctx.folders.konten}/${kontoName}]]`)}
kuendigungsfrist_tage: null
vertrag_ende: null
optimierungspotenzial: null
mandats_id: null

aktiv: true

created: ${heute} 00:00:00
updated: ${heute} 00:00:00
---
`;

	// Das fuehrende "\n" ist die Leerzeile zwischen den beiden Callouts; das
	// abschliessende trimmt assembleBody ohnehin weg. Der Leerfall bleibt "",
	// sonst entstuende ein leerer Warn-Callout.
	const warnung =
		spec.noteExtraWarning === ""
			? ""
			: `\n${wrapCallout("Hinweis aus Auto-Generation", spec.noteExtraWarning, "warning")}\n`;

	// Das "\n" gehoert NICHT in den wrapCallout-Body: ein trailing \n erzeugt dort
	// (bewusst, s. Kit-Modulkopf Punkt 5) eine zusaetzliche ">"-Schlusszeile, die
	// bei gesetztem warnung mitten im Dokument stuende.
	const header =
		`# ${title}\n\n` +
		wrapCallout(
			"Auto-generierter Vertrag aus Ledger-Import",
			`${matching.length} Lastschriften erkannt, Median-Betrag ${betrag.toFixed(MONEY_SCALE)} €, ` +
				`Rhythmus „${rhythmus}". Letzte erkannte Zahlung: ${letzte}.`,
			"info",
		) +
		"\n" +
		warnung;

	return frontmatter + assembleBody(header, autoSection(ctx, matching), USER_DEFAULT);
}

/** Der Teil, den jeder Lauf neu schreibt. */
function autoSection(
	ctx: ImporterContext,
	matching: readonly CategorizedTx[],
): string {
	const abschnitte: string[] = [
		"## Vertragsdaten\n\n" +
			"| Feld | Wert |\n" +
			"|---|---|\n" +
			"| Vertragspartner | `=this.vertragspartner` |\n" +
			"| Vertragsnummer | `=this.aktenzeichen` |\n" +
			"| Betrag | `=this.betrag_eur` € |\n" +
			"| Rhythmus | `=this.rhythmus` |\n" +
			"| Nächste Zahlung | `=this.naechste_zahlung` |\n" +
			"| Kündigungsfrist | `=this.kuendigungsfrist_tage` Tage |\n" +
			"| Vertragsende | `=this.vertrag_ende` |\n" +
			"| Abbucht von | `=this.abbucht_von` |\n" +
			"| Ledger | `=this.ledger_kategorie` |\n" +
			"| Optimierung | `=this.optimierungspotenzial` |",
	];

	const sample = [...matching]
		.sort((a, b) => b.tx.buchungstag.localeCompare(a.tx.buchungstag))
		.slice(0, MAX_SAMPLE_TX);
	if (sample.length > 0) {
		const rows = ["| Datum | Betrag | Verwendungszweck |", "|---|---:|---|"];
		for (const { tx } of sample) {
			const [year = "", month = ""] = tx.buchungstag.split("-");
			const datum = monatsberichtWikilink(ctx, Number(year), Number(month), {
				display: tx.buchungstag,
				forTable: true,
			});
			// Fremder Text, wie in den Mandats- und Report-Notizen: er zerreißt die Tabelle nicht.
			const zweck = neutralizeCellText(tx.verwendungszweck.trim().slice(0, 80));
			rows.push(
				`| ${datum} | ${tx.betrag.abs().toFixed(MONEY_SCALE)} € | ${zweck === "" ? "—" : zweck} |`,
			);
		}
		abschnitte.push(
			`## 🔍 Tx-Stichprobe (letzte ${sample.length} von ${matching.length} Buchungen)\n\n` +
				rows.join("\n"),
		);
	}

	const proMonat = new Map<string, MoneyValue[]>();
	for (const { tx } of matching) {
		const key = tx.buchungstag.slice(0, 7);
		proMonat.set(key, [...(proMonat.get(key) ?? []), tx.betrag.abs()]);
	}
	if (proMonat.size >= 2) {
		const daten = [...proMonat.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([label, werte]) => [label, median(werte)] as const);
		abschnitte.push(
			"## 📈 Betrags-Verlauf pro Monat\n\n" +
				renderMermaidBar("Median-Betrag pro Monat (€)", daten, "EUR"),
		);
	}

	const referenzen = [
		...new Set(
			matching.map(({ tx }) => tx.mandatsreferenz).filter((r) => r !== ""),
		),
	].sort();
	if (referenzen.length > 0) {
		abschnitte.push(
			"## 🔗 Mandate\n\n" +
				referenzen
					.map(
						(r) =>
							`- [[${ctx.notesPrefix}/${ctx.folders.mandate}/${mandatsSlug(r)}|${sepaText(r)}]]`,
					)
					.join("\n"),
		);
	}

	const vertraegeOrdner = `${ctx.notesPrefix}/${ctx.folders.vertraege}`;
	abschnitte.push(
		"## 🔗 Verbindungen\n\n" +
			`- Verträge-Index: [[${vertraegeOrdner}/${ctx.folders.vertraege}|${ctx.folders.vertraege}]]\n` +
			`- Konten-Plan: [[${ctx.notesPrefix}/_Foundation – Konten-Plan und Kategorien|Foundation]]`,
	);

	return abschnitte.join("\n\n");
}
