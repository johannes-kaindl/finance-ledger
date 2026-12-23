// vendored from obsidian-kit@0.164.1, src/apps/finance-ledger/core/dates.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Datums-Bausteine für den Importer-Kern.
 *
 * Bewusst **ohne `Date`**: `new Date(y, m, d)` mit `y < 100` mappt auf 1900+y,
 * und jede `Date`-Konstruktion schleppt eine Zeitzone mit, die beim Formatieren
 * einen Tag verschieben kann. Der Kern rechnet daher durchgängig mit
 * `YYYY-MM-DD`-Strings; sie sortieren lexikografisch korrekt und sind exakt das,
 * was Journal und Frontmatter am Ende brauchen.
 */

import { parseDayFirst, parseIsoDay, type DayParts } from "../../../kit/iso-date";

/** Ein Datum als `YYYY-MM-DD`. */
export type IsoDate = string;

/**
 * `DD.MM.YY` (oder `DD.MM.YYYY`) → `YYYY-MM-DD`; zweistellige Jahre sind immer `2000 + JJ` (code-kit `parseDayFirst`).
 * Wirft, wo das Kit `null` liefert: der Importer bricht bei einem unlesbaren Datum ab.
 */
export function parseGermanDate(raw: string): IsoDate {
	const day = parseDayFirst(raw);
	if (day === null) throw new Error(`Datum erwartet im Format DD.MM.YY, oder der Tag existiert nicht: ${JSON.stringify(raw)}`);
	return day;
}

/** `YYYY-MM-DD` → `{year, month, day}`. Wirft bei unlesbarem oder nicht existierendem Datum. */
export function splitIsoDate(date: IsoDate): DayParts {
	const parts = parseIsoDay(date);
	if (!parts) throw new Error(`Kein ISO-Datum: ${JSON.stringify(date)}`);
	return parts;
}
