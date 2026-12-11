// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/vault-port.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Obsidian-Adapter für den `VaultPort` des Importer-Kerns.
 *
 * Bewusst über `vault.adapter` statt über `TFile`: der Importer schreibt
 * Dutzende Dateien, von denen viele noch nicht existieren — ein
 * `getAbstractFileByPath` würde dort jedes Mal `null` liefern. Der Adapter
 * arbeitet pfadbasiert und ist zugleich mobil-tauglich (kein `fs`, kein
 * `basePath`).
 *
 * Muster aus `vault-crews/src/obsidian/vault-port.ts`; jede Methode delegiert
 * 1:1, alle Pfade laufen durch `normalizePath`. Regeln und Grenzen leben im
 * Kern, nicht hier.
 */

import { normalizePath, type App } from "obsidian";
import type { VaultPort } from "../core/ports";
import { ensureDir } from "../../../kit/ensure-dir";
import { vaultDirname } from "../../../kit/vault-path";

export class ObsidianVaultPort implements VaultPort {
	constructor(private readonly app: App) {}

	async read(path: string): Promise<string> {
		return this.app.vault.adapter.read(normalizePath(path));
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		return this.app.vault.adapter.readBinary(normalizePath(path));
	}

	async write(path: string, content: string): Promise<void> {
		const np = normalizePath(path);
		await this.ensureParent(np);
		await this.app.vault.adapter.write(np, content);
	}

	async writeBinary(path: string, data: ArrayBuffer): Promise<void> {
		const np = normalizePath(path);
		await this.ensureParent(np);
		await this.app.vault.adapter.writeBinary(np, data);
	}

	async exists(path: string): Promise<boolean> {
		return this.app.vault.adapter.exists(normalizePath(path));
	}

	async mkdir(path: string): Promise<void> {
		// adapter.mkdir ist nicht rekursiv; die Elternkette legt das Kit von oben nach unten an (und ein Rennen mit einem zweiten Aufruf ist kein Fehler).
		const np = normalizePath(path);
		await ensureDir(this.app.vault.adapter, np === "/" ? "" : np);
	}

	async list(folder: string): Promise<string[]> {
		const np = normalizePath(folder);
		if (!(await this.app.vault.adapter.exists(np))) {
			return [];
		}
		const listing = await this.app.vault.adapter.list(np);
		// Sortiert, damit ein Import über zwei Läufe dieselbe Reihenfolge sieht —
		// bei gleichem Dedupe-Ergebnis darf die Journal-Reihenfolge nicht wackeln.
		return [...listing.files].sort();
	}

	async remove(path: string): Promise<void> {
		// `adapter.remove` statt `vault.delete`: der Schnappschuss-Ordner trägt einen
		// Punkt-Präfix, seine Dateien sind damit keine `TFile`s und über
		// `getAbstractFileByPath` nicht erreichbar.
		await this.app.vault.adapter.remove(normalizePath(path));
	}

	async stat(path: string): Promise<{ mtime: number } | null> {
		const stat = await this.app.vault.adapter.stat(normalizePath(path));
		return stat ? { mtime: stat.mtime } : null;
	}

	private async ensureParent(normalizedPath: string): Promise<void> {
		const dir = vaultDirname(normalizedPath);
		if (dir !== "") {
			await this.mkdir(dir);
		}
	}
}
