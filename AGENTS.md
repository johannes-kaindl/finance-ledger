# AGENTS.md — finance-ledger

> **Workspace-Standards:** Die verbindliche Leitkonvention steht in `_docs/CONVENTIONS.md` (am Workspace-Root, maintainer-lokal), Modell comply-or-explain.

Conventions for AI agents (Claude Code, Codex, …) working on this repository.

## Project character

Obsidian-Plugin (TypeScript, esbuild), das die Outputs des Schwester-Tools [`26-011-finanzplan-importer`](https://git.jkaindl.de/jkaindl/26-011-finanzplan-importer) im Vault rendert und zurückschreibt: hledger-Journal als filterbare Tabelle, Saldo-/Kategorie-Übersichten, TBC-Triage mit Categorizer-Rules-Verwaltung (Vault-Notes als Source-of-Truth), Dashboard, CSV-Import — wahlweise eingebaut (mobile-fähiger TS-Kern, kein Subprozess).

**Plugin-ID:** `finance-ledger` · **Lizenz:** AGPL-3.0-or-later · **minAppVersion:** 1.15.1

## Architecture principles

### Der Code liegt im Kit (seit Welle 42)

Der ganze Plugin-Code ist die App `finance-ledger` in obsidian-kit (`src/apps/finance-ledger/`, Tests `tests/apps/finance-ledger/`), vendort nach `src/vendor/kit-app/finance-ledger/` (`tools/kit-sync`, nie von Hand ändern). Eigen sind `src/main.ts` (ruft `mountFinanceLedger`), Manifest, die erzeugte `styles.css` (`npm run styles` nach jedem Vendoring), Doku, Build, Release und die Treiber unter `scripts/`. Eine Fachänderung heißt: Kit-Branch, Gate, Tag, Pin, neu vendoren. Die Pfade der folgenden Abschnitte sind relativ zur App.

### Obsidian-import-freie Module

`core/` (mit `core/views/`, `core/aggregator/`, `core/parser/`, `core/state/`) enthält Business-Logik **ohne obsidian-Import**; alles Obsidian-Gebundene liegt unter `obsidian/`. **Neue Logik immer zuerst in ein obsidian-freies Modul.** Gerätelokaler Zustand läuft über `createDeviceStore` aus dem Kit, Muster in `obsidian/state/filterState.ts` (nur Typimport von obsidian).

### Vault-Pfade zentral (Single-Source-of-Truth)

ALLE Vault-Pfade kommen aus `resolveFinancePaths(settings)` in `obsidian/state/financePaths.ts` — **keine hardcodierten Pfade in Views/Modals**. Konfiguration: Setting `financeRoot` (primär)
+ Unterordner-Overrides. Leerer Root → Empty-State. Neue Pfad-Bedarfe IMMER in `financePaths.ts` ergänzen, nie als Literal in einer View.

### Ein-Frontend-Hub

EIN `FinanceHubView` (`obsidian/views/hub/`) mit Tab-Leiste statt mehrerer `registerView`. Muster **mount-once**: jedes Panel wird einmal gemountet, Tab-Wechsel blendet per `is-hidden` um. Panels kennen weder Plugin noch View — Navigation über late-bound `navigate(tabId)`-Callback; Filter-Payloads reisen über den vault-scoped localStorage-Channel.

### Parser-Ownership

Der eingebaute Import (`core/import/`) ist Source-of-Truth für CSV-Parsing und Kategorisierung. Die Parität gegen den Python-Importer ist seit dem 2026-12-11 beendet: der letzte Lauf am echten Bestand ergab `journal.ledger` und `opening_balances.ledger` byte-gleich und `accounts.ledger` gleich bis auf das eine bekannte Zusatzkonto; das Vergleichsskript ist entfernt.

### Keine Node-APIs — gar keine (seit 2026-10-03)

Das Plugin lädt **kein** Node-Modul, auch nicht dynamisch und auch nicht hinter einem `Platform.isDesktop`-Guard: `child_process` und Node-`fs` erzeugen im Store-Review `medium`-Befunde und drücken die Note. `tests/bundle.test.ts` prüft das gebaute `main.js` gegen die vollständige `builtinModules`-Liste. Grund, Messung und was ein Nachbarplugin tut: `docs/internal/decisions.md`.

**Was daraus folgt:** Das Plugin schreibt alle Notiz-Arten des Python-Importers selbst; er wird für keine Notiz mehr gebraucht. Der Kopier-Knopf (`buildImporterCommand`, Einstellung `importerCwd`) ist ein Rückstand, den der Master entscheidet.

### Geld-Arithmetik

**decimal.js mit ROUND_HALF_UP** — nie `Math.round`/Float-Arithmetik auf Beträgen (`Math.round(-0.5)` ergibt `-0`; kaufmännisch wird weg von der Null gerundet, und negative Beträge sind hier die Regel).

### Schnappschüsse der Regel-Änderungen

Vor jedem Schreibvorgang an den Categorizer-Regeln entsteht ein Lauf (Kit `run-snapshot`) unter `<configDir>/plugins/finance-ledger/snapshots/by-run/`, aufbewahrt nach Kit-GFS (Läufe mit gelöschten Notizen zusätzlich, die neuesten 50); alte Dateien unter `<financeRoot>/.fl-snapshots/` werden nur noch gelesen. Regeln und Grund: Regel apps-finance-ledger-snapshots in obsidian-kit.

## Commands

```bash
npm ci                  # install
npm run gate            # das Repo-Gate: build + test + typecheck + typecheck:test + typecheck:scripts + lint (vor jedem Commit)
npm test                # vitest (Verdrahtung und Bundle-Wächter) plus check-no-abs-paths und check-no-nul-bytes
npm run typecheck       # tsc gegen echte obsidian-Typen (CI-Gate)
npm run typecheck:test  # Typprüfung der Tests, tsconfig.test.json (CI-Gate)
npm run lint            # eslint + eslint-plugin-obsidianmd — clean halten
npm run styles          # styles.css aus den vendorten CSS-Konstanten (nach jedem Neu-Vendoring)
npm run build           # main.js (Build-Artefakt, gitignored; aus dem Repo genommen in 250cee3, Build vor den Tests seit 9f50034)
npm run deploy          # build + cp nach ${OBSIDIAN_PLUGIN_DIR}
npm run smoke:gui       # GUI-Smoke gegen laufendes Obsidian (maintainer-lokal, CDP)
```

`npm run typecheck:scripts`, `smoke:gui` und `shots` brauchen Werkzeuge aus dem Maintainer-Workspace (`../../tools/obsidian-cdp/`) und überspringen sich bzw. scheitern außerhalb davon. CI (`.github/workflows/test.yml`) fährt `typecheck`, `typecheck:test`, `test` und `build`; `typecheck:scripts` und `lint` laufen nur im Gate.

## Conventions

### i18n

UI-Sprache folgt Obsidians `getLanguage()` (EN kanonisch/Fallback, DE vollständig). Neue UI-Strings: Key + EN/DE-Eintrag in `strings.ts` der App, nie hartcodierten Text.

Ausnahme: Konto-Präfixe (`Ausgaben:`/`Einnahmen:`) in Daten/Matching bleiben hart deutsch.

### Dezimaltrenner & Tag-Format

`journal.ledger` verwendet **Punkt** (hledger-Standard). Tags stehen als `:tag1:tag2:` auf **einer** Zeile; Pattern `/^; (:[a-z0-9_-]+)+:$/`.

### Test-Konventionen

- Fachtests laufen in obsidian-kit (`tests/apps/finance-ledger/`, eigener obsidian-Mock `obsidian-mock.ts`, Vorlauf `setup.ts` mit `TZ=Europe/Berlin`); hier bleiben `tests/wiring.test.ts` (Hülle, `styles.css`) und `tests/bundle.test.ts`
- Neues Verhalten: erst Test, dann Implementierung (TDD), im Kit
- Die Typprüfung der Tests gehört ins Gate (`npm run typecheck:test`, `tsconfig.test.json`)
- Zahlenformat und Datumszeit folgen der Oberflächensprache (`numberLocale()` in `core/views/helpers.ts`), nie einem festen Land
- Alle Tests grün vor `git commit`; `tests/bundle.test.ts` prüft das **gebaute** main.js (Regressions-Guard gegen untransformierte Node-Builtin-Imports im Bundle)

### Release

`npm run release -- <version>` (`release.mjs`) setzt den Tag, erzeugt den Forgejo-Release mit `main.js`, `manifest.json`, `styles.css` **und** `checksums.sha256` (die vier Assets, die `anysource-sideloader` erwartet und prüft) und schiebt Branch und Tag per Dual-Push nach GitHub; nie `git push github` von Hand, nie `--no-github`. Die Arbeitssession meldet release-reif, die koordinierende Session fährt den Release (CORE-AGENT-14). Weg, Store-Rescan und Verlauf: `../../.claude/rules/release-und-store.md`, `docs/internal/decisions.md`.

## Gotchas

Was das Plugin **nicht** tut:

- Notiz-Schemas nach eigenem Gutdünken ändern: seit E7 schreibt das Plugin alle Notizen selbst, die Feldnamen und Enum-Werte (`status: evergreen`/`in-arbeit`) folgen aber den Vault-Typen `dokument` und `referenz`; ein neues Feld ohne Verbraucher kommt nicht hinein (Kit: `tests/apps/finance-ledger/core/notes/frontmatterSchema.test.ts`)
- Categorizer-**Logik** forken: sie steht einmal im eingebauten Import, Vorschau und CLI rufen dieselbe

## Context index

- Bevor du Notizen des Imports oder die Frontmatter- und Ledger-Schemas anfasst: im Repo obsidian-kit die Regel apps-finance-ledger-import (lädt dort mit den App-Pfaden).
- Bevor du Schnappschüsse oder ihre Rotation änderst: im Repo obsidian-kit die Regel apps-finance-ledger-snapshots.
- Bevor du eine Altentscheidung (keine Node-APIs, Release-Weg und Store-Verteilung, erledigte Konventions-Punkte) übernimmst: `docs/internal/decisions.md`.
- Vor einem Release, einer Store-Einreichung oder einem Rescan: `../../.claude/rules/release-und-store.md`, Skills `plugin-release-setup` und `store-rescan`.
- Bevor du den GUI-Smoke änderst oder fährst: `docs/SMOKE.md` (Checkliste); Treiber-Regeln, Instanz und Lock des Dachs: `../../.claude/rules/gui-smoke-treiber.md`, `../../.claude/rules/obsidian-instanz.md`, `../../.claude/rules/cdp-lock.md`, `../../.claude/rules/staging-vaults.md`.
- Vor UI-Arbeit: `docs/design.md` und `docs/design/` (Design-System, Tokens, Previews), `docs/UI-Cookbook.md` (Chart-Strategie, Snippets), `../../UI-STANDARD.md`, `../../.claude/rules/ui-bausteine.md`; vor Änderungen an `styles.css`: `../../.claude/rules/store-css.md`.
- Für die vollständige Feature-Historie: `CHANGELOG.md` (maßgeblich). Specs und Pläne liegen im Vault-Cockpit im Ordner _SDD (CORE-META-14), nicht im Repo.
- Bevor du eine Regel-ID (CORE-…, PROF-OBS-…) auslegst: `_docs:CONVENTIONS.md`.

## Memory

Projekt-Memory unter `~/.claude/projects/<slug>/memory/` (Index: `MEMORY.md`). Session-Handoff unter `.remember/` (gitignored).

## Abweichungen von der Leitkonvention

Derzeit keine. *(Die CORE-META-09-Abweichung „README bleibt deutsch" ist am 2026-09-02 aufgelöst — `README.md` ist jetzt EN-kanonisch, `README.de.md` trägt die deutsche Fassung. Beide Fassungen sind inhaltsgleich zu halten; wer eine ändert, ändert die andere mit.)*
