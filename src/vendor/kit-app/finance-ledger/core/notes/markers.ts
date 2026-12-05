// vendored from obsidian-kit@0.127.0, src/apps/finance-ledger/core/notes/markers.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Marker-System für generierte Notizen — das Idempotenz-Fundament.
 *
 * Eine Importer-Notiz hat drei Zonen: einen Kopf, den der Nutzer schreiben darf,
 * einen Block zwischen zwei HTML-Kommentaren, den jeder Lauf komplett ersetzt,
 * und alles danach, das wieder dem Nutzer gehört. Ohne diese Trennung ist jeder
 * Re-Import entweder ein Datenverlust oder ein Duplikat.
 *
 * Portiert aus `output/body_template.py` des Python-Importers (roundtrip-stabil,
 * über ~10 Notiz-Typen erprobt). Bewusst ohne jeden Finanz-Bezug geschnitten:
 * das Problem „generierter Abschnitt in einer vom Nutzer editierbaren Notiz"
 * hat kein Nachbar-Plugin gelöst, und bei zehn Notiz-Typen ist das ein
 * Kit-Kandidat (REGISTRY).
 */

import { MarkerError } from "../errors";
import { neutralizeMarkers, splitZone } from "../../../../kit/marker-zone";

export const AUTO_BEGIN = "<!-- BEGIN: AUTO-GENERATED -->";
export const AUTO_END = "<!-- END: AUTO-GENERATED -->";

const MARKERS = { begin: AUTO_BEGIN, end: AUTO_END };

export interface SplitBody {
	/** Alles vor dem BEGIN-Marker. Bei markerloser Notiz der ganze Text. */
	header: string;
	/**
	 * Inhalt zwischen den Markern, ohne die Marker selbst und ohne je einen Zeilenumbruch an den Enden (so
	 * liefert ihn das Kit) — `null`, wenn die Notiz noch keine hat. `null` und `""` sind verschiedene Aussagen:
	 * „nie generiert" gegen „generiert, aber leer".
	 */
	auto: string | null;
	/** Alles nach dem END-Marker. */
	user: string;
}

/**
 * Zerlegt einen Notiz-Körper in seine drei Zonen. Die Suche nach den Markern macht `splitZone` aus code-kit
 * (`marker-zone`); hier bleibt, was dieses Plugin daraus macht.
 *
 * Wirft `MarkerError`, wo das Kit sagt, ein Aufrufer dürfe nicht schreiben:
 * - ein BEGIN ohne END dahinter (`broken`) — ein zweiter Block würde den Text des Nutzers dazwischen einschließen;
 * - ein zweites BEGIN innerhalb des Blocks (`nestedBegins`) — ein zitierter Marker im Kopf machte das erste BEGIN zum
 *   falschen, und beim nächsten Lauf ginge alles bis zum echten Block verloren.
 *
 * Wirft **nicht** mehr, wo bis 0.5.0 geworfen wurde und das Kit anders urteilt: ein END ohne BEGIN davor, auch vor
 * einem vollständigen Paar, ist Text des Nutzers (ein Zitat); ein später angehängter Block wird danach richtig gelesen.
 * Ein END nach dem Block (`strayEnds`) gehört zum Benutzerteil.
 */
export function splitBody(text: string): SplitBody {
	const zone = splitZone(text, MARKERS);
	if (zone.kind === "none") {
		return { header: text, auto: null, user: "" };
	}
	if (zone.kind === "broken") {
		throw new MarkerError("Marker-Asymmetrie: BEGIN gefunden, END fehlt");
	}
	if (zone.nestedBegins > 0) {
		throw new MarkerError("Ein zweiter BEGIN-Marker steht innerhalb des Blocks");
	}
	return { header: zone.before, auto: zone.block, user: zone.after };
}

/**
 * Baut aus den drei Zonen wieder einen Körper.
 *
 * Der Weißraum wird dabei normalisiert (Kopf rechts beschnitten, Block-Inhalt
 * von umschließenden Leerzeilen befreit, genau ein abschließendes `\n`) — genau
 * das macht den Roundtrip byte-stabil: ohne Normalisierung wüchse bei jedem Lauf
 * eine Leerzeile nach, und jeder Import schriebe eine unveränderte Notiz neu.
 */
export function assembleBody(
	header: string,
	auto: string,
	user: string,
): string {
	const parts = [
		header.replace(/\s+$/, ""),
		"",
		AUTO_BEGIN,
		// Text aus Bankdaten oder Regeln darf den Block nicht selbst schließen oder öffnen: ein Marker darin würde beim
		// nächsten Lauf als Zonengrenze gelesen (`nestedBegins`) und der Import wäre für diese Notiz blockiert.
		trimBlankLines(neutralizeMarkers(auto, MARKERS)),
		AUTO_END,
	];
	if (user.trim() !== "") {
		parts.push("", trimBlankLines(user));
	}
	return `${parts.join("\n")}\n`;
}

/**
 * Ersetzt den Auto-Block und lässt Kopf und Benutzerteil stehen — der Hauptweg
 * jedes Notiz-Schreibers.
 *
 * Eine markerlose Notiz wird dabei einmalig nachgerüstet: ihr bisheriger Inhalt
 * wird zum Kopf, der Block kommt darunter. `userDefault` greift nur, wenn es
 * noch keinen Benutzerteil gibt — sonst überschriebe die Vorgabe genau das, was
 * sie schützen soll.
 */
export function replaceAutoSection(
	existing: string,
	auto: string,
	userDefault = "",
): string {
	const { header, user } = splitBody(existing);
	const keptUser = user.trim() === "" ? userDefault : user;
	return assembleBody(header, auto, keptUser);
}

/** Leerzeilen am Anfang und Ende weg, innere Struktur bleibt. */
function trimBlankLines(text: string): string {
	return text.replace(/^\n+|\n+$/g, "");
}
