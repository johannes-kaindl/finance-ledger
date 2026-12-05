// vendored from obsidian-kit@0.125.0, src/apps/finance-ledger/obsidian/nativeImport.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Der Importlauf im Plugin — ohne Python, ohne Subprozess.
 *
 * Diese Schicht besorgt, was der Kern braucht (Konten-Konfiguration, Regeln,
 * Pfade), und ruft dann `runImport`. Sie ist der einzige Ort, der Obsidian
 * kennt; der Lauf selbst ist in Node testbar.
 *
 * Läuft auch auf Mobilgeräten: der Kern berührt kein einziges Node-Modul. Der
 * Weg über den Python-Prozess war der Grund, warum der Import bisher
 * Desktop-only war.
 */

import { parseYaml, type App } from "obsidian";
import { loadCategorizerRules } from "./categorizer-rules/loader";
import { createImporterContext } from "../core/config/context";
import { parseSparzieleConfig, type SparzielSpec } from "../core/config/sparziele";
import { parseVertraegeConfig, type VertragSpec } from "../core/config/vertraege";
import { ConfigError } from "../core/errors";
import { deriveOwnerNames } from "../core/import/categorize";
import { runImport, type ImportResult } from "../core/import/pipeline";
export type { ImportResult };
import { buildRules, type RuleNote } from "../core/import/rules";
import type { LogPort } from "../core/ports";
import type { ResolvedFinancePaths } from "./state/financePaths";
import { loadKontenFromVault } from "./kontenSource";
import { ObsidianVaultPort } from "./vault-port";
import { vaultDirname } from "../../../kit/vault-path";

export interface NativeImportOptions {
	app: App;
	paths: ResolvedFinancePaths;
	log?: LogPort;
}

/**
 * Führt den Import aus.
 *
 * Wirft `ConfigError` mit einer Meldung, die für sich steht — der Aufrufer
 * zeigt sie unverändert an, statt einen Stacktrace weiterzureichen.
 */
export async function runNativeImport(
	options: NativeImportOptions,
): Promise<NativeImportResult> {
	const { app, paths } = options;
	if (!paths.isConfigured) {
		throw new ConfigError(
			"Kein Finanzordner konfiguriert — bitte in den Einstellungen setzen.",
		);
	}

	const vault = new ObsidianVaultPort(app);
	const konten = await loadKontenFromVault(vault, paths.kontenFile);
	const ctx = createImporterContext({
		konten,
		// Die Wikilinks der generierten Notizen hängen am Projektordner selbst.
		notesPrefix: paths.root,
		projektKey: paths.projektKey,
	});

	const { notes, incomplete } = collectRuleNotes(app);
	const result = await runImport({
		vault,
		ctx,
		rules: buildRules(notes),
		ownerNames: deriveOwnerNames(ctx),
		umsatzDir: paths.umsatzDir,
		outDir: vaultDirname(paths.journal),
		stammdaten: {
			vertraege: await loadVertraegeFromVault(vault, paths.vertraegeFile),
		},
		berichte: true,
		dimensionen: true,
		mandate: true,
		report: true,
		sparziele: await loadSparzieleFromVault(vault, paths.sparzieleFile),
		regelRuempfe: { folder: paths.rulesFolder },
		log: options.log,
	});
	return { ...result, incompleteRules: incomplete };
}

export interface NativeImportResult extends ImportResult {
	/** Regel-Notizen mit fehlendem Pflichtfeld — verworfen, aber gemeldet. */
	incompleteRules: string[];
}

/**
 * Liest eine optionale YAML-Konfiguration (`vertraege.yaml`, `sparziele.yaml`), wenn es sie gibt.
 *
 * Anders als `konten.yaml` sind diese Dateien optional: wer keine Verträge oder Sparziele pflegt, bekommt keine Notizen
 * und keinen Fehler. Ein **kaputtes** YAML wird dagegen gemeldet — das ist ein Tippfehler, kein Verzicht.
 */
async function loadOptionalYaml(vault: ObsidianVaultPort, file: string): Promise<unknown> {
	if (file === "" || !(await vault.exists(file))) return null;
	const text = await vault.read(file);
	try {
		return parseYaml(text);
	} catch (e) {
		throw new ConfigError(`${file} ist kein gültiges YAML: ${(e as Error).message}`);
	}
}

async function loadVertraegeFromVault(vault: ObsidianVaultPort, vertraegeFile: string): Promise<VertragSpec[]> {
	return parseVertraegeConfig(await loadOptionalYaml(vault, vertraegeFile)).vertraege;
}

async function loadSparzieleFromVault(vault: ObsidianVaultPort, sparzieleFile: string): Promise<SparzielSpec[]> {
	return parseSparzieleConfig(await loadOptionalYaml(vault, sparzieleFile)).sparziele;
}

/**
 * Regel-Notizen des Vaults in die Form, die der Kern erwartet.
 *
 * Der bestehende Loader wird weiterverwendet — er liest denselben
 * Frontmatter-Vertrag, den auch die Regelverwaltung schreibt. Sortiert wird
 * erst im Kern (`buildRules`), damit beide Wege dieselbe Reihenfolge ergeben.
 */
function collectRuleNotes(app: App): {
	notes: RuleNote[];
	incomplete: string[];
} {
	const { counterpartyRules, paypalRules, incomplete } =
		loadCategorizerRules(app);
	return {
		notes: [...counterpartyRules, ...paypalRules].map((rule) => ({
			pattern: rule.pattern,
			patternType: rule.patternType,
			ledgerAccount: rule.ledgerAccount,
			priority: rule.priority,
			tags: rule.tags,
			aliases: rule.aliases,
			sourceFile: rule.noteFile,
		})),
		incomplete,
	};
}
