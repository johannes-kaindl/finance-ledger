// vendored from obsidian-kit@0.173.0, src/apps/finance-ledger/core/config/context.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Der durchgereichte Konfigurations-Kontext.
 *
 * Der Python-Importer lädt seine Konfiguration beim **Modul-Import** in Globals
 * (`_KONTEN`, `IBAN_TO_LEDGER`, `KONTO_SPECS`, `OWNER_NAMES`, …). In einem
 * Plugin geht das nicht: `loadData()` ist async, zur Ladezeit ist noch nichts da,
 * und eine Settings-Änderung muss beim nächsten Lauf greifen — ein Modul-Global
 * würde den alten Stand konservieren, bis Obsidian neu startet.
 *
 * Deshalb hält **kein** Modul des Kerns Konfiguration; jede Funktion, die sie
 * braucht, bekommt diesen Kontext als Parameter. Das ist der Umbau, der laut
 * Roadmap „praktisch jede Funktionssignatur betrifft" — er passiert hier einmal,
 * am Fundament, damit ihn keine spätere Etappe nachziehen muss.
 */

import { type KategorieOrdner, normalizeOrdner } from "../accounts/kategorienOrdner";
import { type KontoWurzeln, normalizeWurzeln } from "../accounts/wurzeln";
import { isFrontmatterKeyName } from "../../../../kit/frontmatter-patch";
import { localDate } from "../../../../kit/local-stamp";
import type { IsoDate } from "../dates";
import {
	activeKonten,
	ibanById,
	ownSpelling,
	ibanByRolle,
	ibanToFilename,
	ibanToLedger,
	importedLedgerAccounts,
	ledgerByRolle,
	type KontenConfig,
	type KontoSpec,
} from "./konten";
import { normalizeVaultDir } from "../../../../kit/vault-path";

/**
 * Zeitquelle. Als Port, damit Perioden-Logik („aktueller Monat") testbar bleibt —
 * ein Test, der vom echten Datum abhängt, wird irgendwann von selbst rot.
 */
export interface ClockPort {
	/** Heutiges Datum als `YYYY-MM-DD` in lokaler Zeit. */
	today(): IsoDate;
}

/** Uhr, die ein festes Datum liefert — der Default in Tests. */
export function fixedClock(date: IsoDate): ClockPort {
	return { today: () => date };
}

/** Uhr auf Basis der Systemzeit. Bewusst lokal, nicht UTC: Buchungstage sind lokal. */
export function systemClock(): ClockPort {
	return {
		today: () => localDate(new Date()),
	};
}

export interface ImporterContextInput {
	konten: KontenConfig;
	/**
	 * Vault-relativer Projektordner, unter dem die generierten Notizen liegen —
	 * Basis aller Wikilinks (Python: `FINANCE_VAULT_PREFIX`).
	 */
	notesPrefix: string;
	/** Abweichende Ordnernamen; nicht Genanntes bleibt auf der Vorgabe. */
	folders?: Partial<NoteFolders>;
	/** Schlüssel der Verknüpfung zur Projektnotiz im Frontmatter; leer oder unbrauchbar ergibt `projektbezug`. */
	projektKey?: string;
	clock?: ClockPort;
	/** Wurzelnamen des Kontenbaums; ohne Angabe gilt `konten.wurzeln`, sonst der deutsche Standard. */
	wurzeln?: Partial<KontoWurzeln>;
	/** Ordnernamen der Berichts-Kategorien; ohne Angabe gilt `konten.kategorien`, sonst die deutsche Liste. */
	kategorien?: Partial<KategorieOrdner>;
}

/**
 * Ordnernamen der generierten Notiz-Gattungen, jeweils unter `notesPrefix`.
 *
 * Im Python-Importer stehen diese Namen als Literale in jedem Wikilink-Bauer.
 * Hier gehören sie in den Kontext, weil das Plugin drei davon bereits über
 * Einstellungen führt (`state/financePaths.ts`): verlinkt der Importer nach
 * `45-Kategorien`, während die Ansicht `Kategorien` liest, zeigen die Links
 * ins Leere — und zwar still.
 */
export interface NoteFolders {
	kategorien: string;
	empfaenger: string;
	rules: string;
	konten: string;
	vertraege: string;
	mandate: string;
	sparziele: string;
	/** Ordner der Tx-Typ-Notizen (`50-Tx-Typen`, nicht zu verwechseln mit `50-Mandate`). */
	txTypen: string;
	monatsberichte: string;
	quartalsberichte: string;
	jahresberichte: string;
	/** Ordner der Bases, die die Berichte einbetten. */
	bases: string;
}

/** Die Namen, die der Python-Importer fest verdrahtet hat. */
export const DEFAULT_NOTE_FOLDERS: NoteFolders = {
	kategorien: "45-Kategorien",
	empfaenger: "60-Empfänger",
	rules: "55-Categorizer-Rules",
	konten: "10-Konten",
	vertraege: "20-Verträge",
	mandate: "50-Mandate",
	sparziele: "30-Sparziele",
	txTypen: "50-Tx-Typen",
	monatsberichte: "40-Monatsberichte",
	quartalsberichte: "70-Quartalsberichte",
	jahresberichte: "80-Jahresberichte",
	bases: "05-Bases",
};

/**
 * Konfiguration plus die daraus abgeleiteten Nachschlagetabellen.
 *
 * Die Ableitungen werden einmal beim Bauen berechnet, nicht bei jedem Zugriff:
 * sie werden pro Import über tausende Buchungen befragt.
 */
export interface ImporterContext {
	readonly konten: KontenConfig;
	/** Nur aktive Konten, in Konfigurationsreihenfolge. */
	readonly activeKonten: readonly KontoSpec[];
	readonly notesPrefix: string;
	/** Letztes Segment des Prefix = Name der Projekt-Ordnernotiz. */
	readonly projectNote: string;
	/** Schlüssel der Verknüpfung zur Projektnotiz im Frontmatter (Standard `projektbezug`, das Vault-Schema des Maintainers kennt `projekt`). */
	readonly projektKey: string;
	readonly folders: NoteFolders;
	readonly clock: ClockPort;
	/** Wurzelnamen, unter denen der Importer Konten anlegt (vollständig, Standard deutsch). */
	readonly wurzeln: KontoWurzeln;
	/** Ordner der Berichts-Kategorien unter der Ausgaben-Wurzel (Suffix → Ordnername, vollständig, Standard deutsch). */
	readonly ordner: KategorieOrdner;

	readonly ibanToLedger: ReadonlyMap<string, string>;
	readonly ledgerByRolle: ReadonlyMap<string, string>;
	readonly ibanByRolle: ReadonlyMap<string, string>;
	readonly ibanById: ReadonlyMap<string, string>;
	readonly ibanToFilename: ReadonlyMap<string, string>;
	readonly importedLedgerAccounts: ReadonlySet<string>;
}

export const DEFAULT_NOTES_PREFIX = "Finanzplan";

/** Der Schlüssel, den Importer und Plugin immer geschrieben haben; Notizen anderer Nutzer tragen ihn. */
export const DEFAULT_PROJEKT_KEY = "projektbezug";

/**
 * Ein Schlüssel, der als einfacher YAML-Schlüssel ohne Anführungszeichen steht. Die Regel ist die des Kits (`isFrontmatterKeyName` aus
 * `frontmatter-patch.ts`, dieselbe Prüfung wie `patchFrontmatter` als `invalid-key`). Alles andere (leer, Doppelstrich vorweg, Doppelpunkt, `#`, Klammern, Anführungszeichen) würde die Zeile `<key>:` zerlegen und fällt still auf den Standard zurück.
 */
export function normalizeProjektKey(raw: string | undefined): string {
	const key = (raw ?? "").trim();
	// `null` besteht die Kit-Regel, Obsidian liest es aber als leeren Schlüssel (gemessen 2026-11-12): die Verknüpfung wäre unsichtbar.
	if (/^null$/i.test(key)) return DEFAULT_PROJEKT_KEY;
	return isFrontmatterKeyName(key) ? key : DEFAULT_PROJEKT_KEY;
}

export function createImporterContext(
	input: ImporterContextInput,
): ImporterContext {
	const notesPrefix = normalizePrefix(input.notesPrefix);
	return {
		konten: input.konten,
		activeKonten: activeKonten(input.konten),
		notesPrefix,
		// Nicht `baseName`: der letzte NICHT LEERE Abschnitt, ein Schrägstrich am Ende gäbe sonst "".
		projectNote: notesPrefix.split("/").filter(Boolean).at(-1) ?? notesPrefix,
		projektKey: normalizeProjektKey(input.projektKey),
		folders: { ...DEFAULT_NOTE_FOLDERS, ...input.folders },
		clock: input.clock ?? systemClock(),
		wurzeln: normalizeWurzeln(input.wurzeln ?? input.konten.wurzeln),
		ordner: normalizeOrdner(input.kategorien ?? input.konten.kategorien),
		ibanToLedger: ibanToLedger(input.konten),
		ledgerByRolle: ledgerByRolle(input.konten),
		ibanByRolle: ibanByRolle(input.konten),
		ibanById: ibanById(input.konten),
		ibanToFilename: ibanToFilename(input.konten),
		importedLedgerAccounts: importedLedgerAccounts(input.konten),
	};
}

/** Kontonummer zu einer Kontoangabe aus `vertraege.yaml` oder `sparziele.yaml`: vorgesehen ist die `id`, eine IBAN gilt in jeder Schreibweise. */
export function ibanOf(ctx: ImporterContext, konto: string): string {
	return ctx.ibanById.get(konto) ?? ownSpelling(ctx.konten)(konto);
}

/** Führende/abschließende Schrägstriche weg — sonst entstehen `[[/x/y]]`-Links. */
function normalizePrefix(prefix: string): string {
	const trimmed = normalizeVaultDir(prefix.trim());
	return trimmed === "" ? DEFAULT_NOTES_PREFIX : trimmed;
}
