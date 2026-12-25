// vendored from obsidian-kit@0.171.0, src/pure/hledger-accounts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Die `account`-Deklarationen eines hledger-Journals so gelesen, wie hledger sie liest (Erstverbraucher finance-ledger: Kontenplan schreiben und Kontotypen anzeigen).
 *
 * Gemessen an hledger 1.52.1: Der Kontoname endet erst an ZWEI Leerraumzeichen, ein einzelnes (auch Tab oder geschütztes Leerzeichen) gilt darin als Leerzeichen; was zwischen `comment` und `end comment` steht, ist keine Deklaration;
 * unter `apply account P` heißt `account X` in Wahrheit `P:X`; hinter `alias` kann ein Name umbenannt werden. Obsidian-frei und ohne Vault-Annahme: Kandidat für code-kit.
 */

export interface AccountDeclaration {
	/** Der Name, unter dem hledger das Konto kennt (mit dem Vorsatz aus `apply account`). */
	name: string;
	/** Zeile der Deklaration (ab 0) und die erste Zeile hinter ihren eingerückten Unterzeilen. */
	line: number;
	end: number;
	/** Hinter einem `alias` ohne `end aliases`: hledger kann das Konto anders nennen. */
	aliased?: true;
}

export interface AccountDeclarations {
	accounts: AccountDeclaration[];
	/** Erste Zeile, ab der ein neues `account` nicht mehr sicher unter seinem Namen gälte: `alias`, `apply account` oder ein Kommentarblock ohne Ende. */
	barrier?: number;
}

/** Liest die Deklarationen aus den Zeilen einer Datei. Ein `\r` am Zeilenende stört nicht. */
export function accountDeclarations(lines: readonly string[]): AccountDeclarations {
	const accounts: AccountDeclaration[] = [];
	const prefixes: string[] = [];
	let aliased = false;
	let comment: number | undefined;
	let barrier: number | undefined;
	const nameOf = (text: string): string => /^(.*?)(?=\s{2}|$)/.exec(text)?.[1]?.trim().replace(/\s/g, " ") ?? "";
	lines.forEach((raw, line) => {
		const text = raw.trimEnd();
		if (comment !== undefined) {
			if (text === "end comment") comment = undefined;
			return;
		}
		if (text === "comment") { comment = line; return; }
		// hledger nimmt jede Direktive auch mit `!` oder `@` davor und die mehrwortigen mit beliebigem Leerraum dazwischen.
		if (/^[!@]?alias\s/.test(text)) { aliased = true; barrier ??= line; return; }
		if (/^[!@]?end\s+aliases\s*(?:;.*)?$/.test(text)) { aliased = false; return; }
		const prefix = /^[!@]?apply\s+account\s+(.*)$/.exec(text)?.[1];
		if (prefix !== undefined) { prefixes.push(nameOf(prefix)); barrier ??= line; return; }
		if (/^[!@]?end\s+apply\s+account\s*(?:;.*)?$/.test(text)) { prefixes.pop(); return; }
		const own = /^[!@]?account\s+(.*)$/.exec(text)?.[1];
		const name = own === undefined ? "" : nameOf(own);
		if (name === "") return;
		let end = line + 1;
		while (/^[ \t]+\S/.test(lines[end] ?? "")) end++;
		accounts.push({ name: [...prefixes, name].join(":"), line, end, ...(aliased ? { aliased: true as const } : {}) });
	});
	const first = comment === undefined ? barrier : Math.min(comment, barrier ?? comment);
	return { accounts, ...(first === undefined ? {} : { barrier: first }) };
}

/** Ein von Hand oder aus einer Auswahl gekommener Kontoname so, dass hledger ihn als einen Namen liest: ohne Rand, ein Leerzeichen zwischen Wörtern (zwei beendeten ihn) und ohne den Kommentar dahinter.
 *  Finance Ledger bot bis 0.18.5 `Ausgaben:Zoo  ; note: Jahreskarte` samt Kommentar an, und so steht es in gespeicherten Regeln. */
export const cleanAccountName = (text: string): string => text.replace(/\s{2};[^]*$/, "").trim().replace(/\s+/g, " ");

/** Der Wert eines `type:`-Tags, wie geschrieben; `undefined` ohne. hledger liest ihn aus dem Kommentar der Zeile und aus den Kommentarzeilen direkt darunter; eine Unterzeile ohne `;` beendet den Kommentar. */
export function declaredType(lines: readonly string[], d: Pick<AccountDeclaration, "line" | "end">): string | undefined {
	const typeIn = (comment: string | undefined): string | undefined => /(?:^|\s)type:[ \t]*([A-Za-z]+)/.exec(comment ?? "")?.[1];
	const own = typeIn(/\s{2};(.*)$/.exec((lines[d.line] ?? "").trimEnd())?.[1]);
	if (own !== undefined) return own;
	for (const raw of lines.slice(d.line + 1, d.end)) {
		const comment = /^\s+;(.*)$/.exec(raw.trimEnd());
		if (!comment) return undefined;
		const type = typeIn(comment[1]);
		if (type !== undefined) return type;
	}
	return undefined;
}
