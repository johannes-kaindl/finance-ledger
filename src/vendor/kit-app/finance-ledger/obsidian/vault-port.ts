// vendored from obsidian-kit@0.164.3, src/apps/finance-ledger/obsidian/vault-port.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Der `VaultPort` des Importer-Kerns über den pfadbasierten Kit-Port (`vault-adapter-port`): `vault.adapter` statt `TFile`, weil der
 * Importer viele Dateien schreibt, die noch nicht existieren, und der Schnappschuss-Ordner keine `TFile`s hat. Mobil-tauglich.
 */
import type { App } from "obsidian";
import type { VaultPort } from "../core/ports";
import { vaultAdapterPort } from "../../../kit-obsidian/vault-adapter-port";

export function obsidianVaultPort(app: App): VaultPort {
	const port = vaultAdapterPort(app.vault.adapter);
	// Der Kern will nur die Dateien, sortiert: ein Import sieht so in zwei Läufen dieselbe Reihenfolge.
	return { ...port, list: (folder) => port.listFiles(folder) };
}
