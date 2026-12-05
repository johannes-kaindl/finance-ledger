// Verdrahtung der Plugin-Hülle: die Klasse ruft die App, und die styles.css ist die erzeugte Fassung der vendorten CSS-Konstanten. Die Fachtests laufen in obsidian-kit (`tests/apps/finance-ledger/`).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
import FinancePlugin from "../src/main";
import * as app from "../src/vendor/kit-app/finance-ledger";
import { buildStyles } from "../scripts/build-styles.mjs";

vi.mock("../src/vendor/kit-app/finance-ledger", async (original) => ({ ...(await original<typeof app>()), mountFinanceLedger: vi.fn() }));

describe("Plugin-Hülle", () => {
	it("onload ruft mountFinanceLedger mit dem Plugin", async () => {
		const plugin = Object.create(FinancePlugin.prototype) as FinancePlugin;
		await plugin.onload();
		expect(app.mountFinanceLedger).toHaveBeenCalledWith(plugin);
	});
});

describe("styles.css", () => {
	const css = readFileSync("styles.css", "utf8");
	it("ist die erzeugte Fassung (nach jedem Neu-Vendoring: npm run styles)", () => {
		expect(css).toBe(buildStyles());
	});
	it("trägt jede *_CSS-Konstante der vendorten Bausteine wortgleich, ohne Einsetzungs-Rest", () => {
		const dir = "src/vendor/kit-obsidian";
		expect(findVendoredCss(dir).length).toBeGreaterThan(0);
		expect(missingKitCss(dir, css)).toEqual([]);
		expect(css).not.toContain("${");
	});
});
