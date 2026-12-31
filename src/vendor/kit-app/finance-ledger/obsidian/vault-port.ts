// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/vault-port.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Der `VaultPort` des Importer-Kerns über den pfadbasierten Kit-Port (`vault-adapter-port`): `vault.adapter` statt `TFile`, weil der
 * Importer viele Dateien schreibt, die noch nicht existieren, und der Schnappschuss-Ordner keine `TFile`s hat. Mobil-tauglich.
 *
 * Vorhandene Notizen gehen über `replaceNote` und `editNote`: Der Adapter schreibt nur die Datei, und ein offener Editor mit Ungesichertem legte
 * danach den alten Text darüber. Kehrt `write` zurück, steht der Text in der Notiz auf der Platte; sonst wirft es mit einem Satz, der sie nennt.
 */
import { normalizePath, TFile, type App } from "obsidian";
import type { VaultPort } from "../core/ports";
import { editNote, replaceNote } from "../../../kit-obsidian/edit-note";
import { flushNote } from "../../../kit-obsidian/note-flush";
import { vaultAdapterPort } from "../../../kit-obsidian/vault-adapter-port";
import { noteName } from "../../../kit/rel-path";
import { t } from "../strings";

export function obsidianVaultPort(app: App): VaultPort {
	const port = vaultAdapterPort(app.vault.adapter);
	/** Je Notiz der Text, aus dem der Lauf den neuen gerechnet hat. Trägt sie beim Schreiben einen anderen, bleibt sie, wie sie ist. */
	const seen = new Map<string, string>();
	const noteAt = (path: string): string | null => {
		const at = normalizePath(path);
		return /\.md$/i.test(at) && app.vault.getAbstractFileByPath(at) instanceof TFile ? at : null;
	};
	return {
		...port,
		// Der Kern will nur die Dateien, sortiert: ein Import sieht so in zwei Läufen dieselbe Reihenfolge.
		list: (folder) => port.listFiles(folder),
		read: async (path) => {
			const note = noteAt(path);
			if (note === null) return port.read(path);
			await flushNote(app, note);
			const text = await port.read(note);
			seen.set(note, text);
			return text;
		},
		write: async (path, content) => {
			const note = noteAt(path);
			if (note === null) return port.write(path, content);
			const before = seen.get(note);
			if (before === undefined) await editNote(app, note, () => content);
			else if ((await replaceNote(app, note, before, content)) === "stale") throw new Error(t("import.noteChanged", noteName(note)));
			seen.set(note, content);
		},
	};
}
