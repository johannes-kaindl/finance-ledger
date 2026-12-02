import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Alle Symbole des Plugins sind Lucide-Strichzeichnungen (setIcon). Eine Füllung macht daraus Klötze: beim
// Euro-Abzeichen verschwindet das „€“, und seit die Tab-Leiste unter 400 px nur noch Symbole zeigt, ist es das
// einzige Kennzeichen eines Tabs (gemessen am iPhone, 2026-12-02).
describe("Symbole: die styles.css füllt keine SVG", () => {
	it("keine Regel mit svg im Selektor setzt fill auf etwas anderes als none", () => {
		const css = readFileSync("styles.css", "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
		const regeln = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.map((m) => ({ selektor: (m[1] ?? "").trim(), rumpf: m[2] ?? "" }))
			.filter((r) => /\bsvg\b/.test(r.selektor));
		expect(regeln.length).toBeGreaterThan(0);
		const gefuellt = regeln.filter((r) => r.rumpf.split(";").some((d) => /^\s*fill\s*:(?!\s*none\b)/.test(d)));
		expect(gefuellt.map((r) => r.selektor)).toEqual([]);
	});
});
