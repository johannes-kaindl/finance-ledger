# Finance Ledger

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/finance-ledger/blob/main/README.de.md)

An Obsidian plugin that renders hledger journals as filterable tables with balance and category dashboards, transaction triage and categorizer-rule management — fed by a companion Python importer.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/finance-ledger?label=release)](https://github.com/johannes-kaindl/finance-ledger/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%20%7C%20Desktop%2BMobile-lightgrey)

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/hero.png" width="640" alt="Obsidian with an account note open on the left and the Finance hub on the right: a filterable transaction table with date, payee, account chips, amounts and tags.">

> Plugin ID: `finance-ledger` (until 2026-06-10: `finance`).

## Status

**As of 2026-10-18 — importer port complete (E6, E7):** the built-in import now writes every note the Python importer wrote: category (`45-Kategorien`), payee (`60-Empfänger`) and transaction-type (`50-Tx-Typen`) notes, mandate notes (`50-Mandate`), savings goals (`30-Sparziele`, from an optional `sparziele.yaml`), the bodies of the categorizer rule notes and the import report (`Ledger/import_report.md`). On a 293-transaction test set all 11 note folders, the journal and the report match the Python importer (`npm run parity`; known, intended differences are listed in the changelog). Notes that already exist are updated in place and never lose your own text. The Python importer is no longer needed for anything.

**As of 2026-10-16 — importer port, stage E5:** the built-in import now also writes the monthly, quarterly and yearly reports (`40-Monatsberichte`, `70-Quartalsberichte`, `80-Jahresberichte`) — without Python. They match the Python importer byte for byte on a 293-transaction test set (13 months, 5 quarters, 2 years; `npm run parity`). Unlike the Python importer, a report that already exists is updated in place: your own tags, fields and notes survive, `created` stays.

**As of 2026-08-17 — importer port, stages E0–E3:** the built-in import now writes `journal.ledger`, `accounts.ledger`, `opening_balances.ledger` **and** the account and contract notes — without Python. It only touches what it produced itself: `anfangssaldo_eur`, `created`, foreign frontmatter fields and everything below the `AUTO-GENERATED` marker survive every run. Verified by `npm run smoke:gui` against a running Obsidian (21/21; control run with the patch path removed: 15/20). Reports and dimension notes (E4–E7) still came from the Python importer then, run from a terminal.

**As of 2026-10-03 — the subprocess is gone entirely:** the import dialog, its anti-duplicate preview and the re-import button no longer start the Python importer. The plugin loads no Node module at all (`tests/bundle.test.ts` guards the built `main.js`), which is what the Obsidian store review flags as *Shell Execution* and *Direct Filesystem Access*.

**Before that, as of 2026-08-04 — stages E0+E1:** CSV import runs **inside the plugin itself** (TypeScript, no Python subprocess). Verified byte-for-byte against the Python importer on real data: `journal.ledger` identical (1,576 transactions, 12 CSVs). Reproducible with `npm run parity`.

**As of 2026-06-10 (post phase 1 of the publication track):** slices 1–10 plus the F15 design system merged. Mobile readiness (`Platform.isMobile` guards) and the design system (KSP palette + finance tokens + light mode) integrated.

**Slice-10 detail-pages layer:** the importer writes 7 additional wikilink axes, 2 new note classes (transaction types + mandates) and a life-area layer into the vault. Plugin code unchanged (tolerant of extended note schemas).

**Tests:** feature tests run in obsidian-kit (`tests/apps/finance-ledger/`), wiring and bundle guard here. **Bundle size:** ~295 kB (`main.js`).

## Features

### Views

- **Ledger viewer** — sortable and filterable table of every transaction in `journal.ledger`, with click-through navigation to category, account and payee notes
- **Balance overview** — **as-of-aware**: shows `opening balance (as-of date per account) + transactions after that date`. Transactions before the as-of date are filtered out, so the bootstrap workflow never double-counts. Accounts without `anfangssaldo_eur:` get a TBC marker.
- **Category overview** — hierarchical aggregate of all categories with percentage share, for a period of your choice (this month, last month, this quarter, this year, last year or a free date range; the period travels with you when you click through to the ledger)
- **TBC triage** — every `:tbc:` transaction with a one-click action: *assign account, save categorizer rule, remove tag*
- **Categorizer rules** — every rule grouped by account with its number of matches in the journal, conflicts and incomplete rules on top; edit a rule, merge two rules (the pattern of the merged one becomes an alias; the merged rule is marked as deprecated, deleted or archived, as set in the settings), rename an account in all rules, and archive or delete deprecated rules. Every change asks first, and after it the tab offers to rebuild the journal. Archiving (also as the setting for a merged rule) moves notes, and Obsidian then updates links to them in other notes, depending on your link settings. Those other notes are not part of the saved state: after a restore their links point to the same rules again, but with the link format *shortest path when possible* they stay in the short form instead of your original spelling.
- **Finance dashboard** — five-card overview (balances, TBC backlog, recurring items, top spending categories, upcoming contract payments)

### Actions

- **Rebuild journal from CSVs (built-in)** — a command that produces `journal.ledger` and `accounts.ledger` inside the plugin: no Python, no `uv`, no subprocess. Works on mobile too. Account configuration comes from a `konten.yaml` in the vault (setting: *accounts file*).
- **CSV import modal** — add several CSVs, see an anti-duplicate preview per file, then run the import. All of it inside the plugin: no Python, no subprocess, no temporary files outside the vault — so it works on mobile too.
- **Re-import** — re-runs the built-in import with a UI lock and counter reset
- **Snapshot before writing rules** — before every change the plugin saves the affected rule notes in its folder inside the vault configuration, kept under grandfather-father-son rotation (the 6 newest of today, plus the oldest of each of the last 7 days, 4 weeks and 6 months; the newest run always stays; runs that deleted rule notes are kept in addition, the newest 50). **Restore…** under *Earlier states* in the rules tab brings back the state from before a change.
- **Categorizer rule modal** — define a new pattern rule with a live match counter and conflict check; writes to `categorizer-rules/`
- **Account suggestions** — type-ahead built from `accounts.ledger` plus a frontmatter crawl, deduplicated
- **Deep-link URI** — `obsidian://finance?mode=filter&kategorie=…` (also `empfaenger=`, `account=`) to drive the filters from outside

### What it looks like

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/dashboard.png" width="640" alt="Dashboard tab with cards for account balances, recent activity, quick navigation, quick actions and the largest spending categories of the current month.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/balances.png" width="640" alt="Balances tab: per account the opening balance with its as-of date, the movement since that date and the current balance.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/categories.png" width="640" alt="Categories tab: spending categories as a hierarchy with amount and percentage share.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/triage.png" width="640" alt="To-classify tab: four unassigned transactions with amount and a Classify button each, with the total row below.">

## How it works

The plugin **does not compute from raw data** — it reads the hledger journal the importer wrote and turns it into views. The one place where it does compute is the account balance:

### As-of-aware balance logic

The plugin parses `opening_balances.ledger` with a small dedicated parser (`src/vendor/kit-app/finance-ledger/core/aggregator/openingBalances.ts`):

```typescript
parseOpeningBalances(text: string): Map<account, {amount, standAm}>
```

`computeSaldo(account)` = `opening.amount + Sum(tx where tx.date > opening.standAm)`.

Bootstrap workflow: you put the current bank balance and today's date into the account note's frontmatter (`anfangssaldo_eur` + `anfangssaldo_stand_am`). The importer turns that into `opening_balances.ledger`. The plugin then filters out transactions before the as-of date.

## Requirements

- **Obsidian 1.15.1 or newer**, desktop and mobile (`isDesktopOnly: false`).
- An **hledger journal in the vault** — `journal.ledger`, `accounts.ledger` and optionally `opening_balances.ledger`. Without a journal the views show nothing.
- For the **built-in** journal rebuild from CSVs: a `konten.yaml` in the vault. No Python, no `uv` — this path works on mobile as well.
- Optional `vertraege.yaml` (contract notes) and `sparziele.yaml` (savings goals) next to `konten.yaml`. The Python importer is not needed.

### Account names

The views read the **type** of an account (asset, liability, income, expense, equity) from the chart of accounts, not from its name. An `account` line in `accounts.ledger` carries it as an hledger tag (`account Savings  ; type: A`, values `A` `L` `E` `R` `X` or `Asset` `Liability` `Equity` `Revenue` `Expense`) and applies to every sub-account. Without a tag the root of the name decides: `Assets`, `Liabilities`, `Income` (or `Revenues`), `Expenses`, `Equity` in English and `Aktiva`, `Passiva`, `Einnahmen`, `Ausgaben`, `Eigenkapital` in German. A chart of accounts in either language works as it is.

The built-in import creates a few accounts of its own (catch-all, bank fees, interest, opening balance, the clearing account for transfers between your accounts). It creates them under the German roots unless `konten.yaml` says otherwise:

```yaml
kontowurzeln:
  asset: Assets
  liability: Liabilities
  income: Income
  expense: Expenses
  equity: Equity
  clearing: Clearing
```

Name only the roots you want to change. For roots that differ from the German defaults the import writes the matching `type:` tags into `accounts.ledger`. 

The reports sort expenses into 17 categories by the folder directly below the expense root (`Expenses:Groceries:...`). The folder names default to German (`Wohnen`, `Lebensmittel`, …); the key of each category (`wohnen`, `lebensmittel`, …) is fixed, because it is the front matter field of the reports and budgets. A `kategorien:` block in `konten.yaml` renames the folders, so a chart of accounts with `Expenses:Groceries` lands under *Lebensmittel* instead of *Sonstiges*:

```yaml
kategorien:
  lebensmittel: Groceries
  wohnen: Housing
  bankgebuehren: Bank_Fees
  sonstiges: Misc
  unkategorisiert: Uncategorized
```

Name only the categories you want to change; the keys are `wohnen`, `tech_abos`, `versicherung`, `lebensmittel`, `essen_auswaerts`, `kommunikation`, `mobilitaet`, `steuern`, `gesundheit`, `freizeit`, `sonstiges`, `online_shopping`, `spende`, `mitgliedschaft`, `privat_transfers`, `bankgebuehren`, `unkategorisiert`. A folder name must be a single segment and may belong to one category only; an unknown key or a duplicate is reported when `konten.yaml` is read. The import creates its own accounts (bank fees, catch-all) under the folder names you chose.

## Install

**Recommended — from the community store:** Obsidian → Settings → Community plugins → Browse → search for **Finance Ledger** → Install → Enable. Updates arrive through Obsidian like for any other plugin.

**Alternatively — via [AnySource Sideloader](https://git.jkaindl.de/jkaindl/anysource-sideloader)**, which installs and updates plugins from any git forge. Subscribe to this catalog once:

```
https://git.jkaindl.de/jkaindl/obsidian-catalog/raw/branch/main/catalog.json
```

Finance Ledger then appears in the sideloader's plugin list and updates like any other plugin — no manual copying, and every download is checksum-verified.

**By hand**, if you would rather not use either:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/finance-ledger/releases).
2. Copy them into `<vault>/.obsidian/plugins/finance-ledger/`.
3. Obsidian → Settings → Community plugins → enable **Finance Ledger**.

Updates then have to be repeated by hand — the store and the sideloader exist to avoid exactly that.

From source: `npm install && npm run build` produces the same files; `npm run deploy` puts them straight into a configured vault (see *Build and deploy*).

## Usage

The pie-chart icon in the ribbon opens the dashboard. Everything else lives in the command palette:

| Command | View |
|---|---|
| `Open finance dashboard` | five-card overview: balances, TBC backlog, recurring items, top spending, upcoming contracts |
| `Open ledger viewer` | the filterable transaction table |
| `Open balance overview` | balance per account, corrected for the as-of date |
| `Open category overview` | hierarchical category aggregate |
| `Open TBC triage` | the open `:tbc:` transactions with one-click assignment |
| `Open categorizer rules` | the rules tab |
| `Rename account in rules` | asks for the old and the new account, then renames it in all rules |
| `Archive deprecated rules` / `Delete deprecated rules` | moves or deletes all rules marked as deprecated, after a confirmation |
| `Restore rules before the last change` | brings back the newest saved state, after a confirmation |
| `Rebuild journal from CSVs (built-in)` | rebuilds `journal.ledger` and `accounts.ledger` — no external process |
| `Import CSV` | multi-file upload with deduplication; if it replaces a file of the same name, the old version is kept |
| `Restore an earlier statement CSV` | brings back the earlier version of a statement file the import replaced; rebuild the journal afterwards |

The usual loop: rebuild or import the journal → work through **TBC triage** (each assignment also writes a categorizer rule, so the same transaction lands by itself next time) → read the dashboard.

From outside, the ledger can be opened with a filter through `obsidian://finance?mode=filter&kategorie=…&empfaenger=…&account=…` (every parameter optional).

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings). The commands need Obsidian 1.12.2 or newer, which this plugin requires anyway. They run as `obsidian <command>` against the running desktop app and answer in English. In a vault that is not the default vault, only `vault=<name>` **as the first argument** reaches them; without it the CLI answers `Error: Command … not found`. The exit code of the CLI is 0 on errors too and stderr stays empty; `obsidian-shell run` turns a failed answer into exit 20. Add `format=json` for scripts and read `ok` in that answer.

| Command | Parameters | What it does |
|---|---|---|
| `finance-ledger:status` | | Lists the commands, whether a finance folder is set, the last re-import, the rules added since, and the display settings |
| `finance-ledger:tbc` | `limit=` (20) | Reads: the counterparties still to classify, by name, with number and sum of their transactions |
| `finance-ledger:balances` | `limit=` (20) | Reads: the balances of the asset accounts, highest first |
| `finance-ledger:categories` | `from=`, `to=` (`YYYY-MM-DD`, both included), `kind=` (`expense`, `income`, `all`; `expense` without it), `limit=` (20) | Reads: sums per category, parents before their children |
| `finance-ledger:rule-check` | `pattern=` (required), `type=` (`substring`, `paypal-sub`; `substring` without it) | Reads: how many transactions a pattern matches and whether the app would save a rule for it |
| `finance-ledger:postings` | `account=` (with everything under it), `counterparty=` (part of the name), `from=`, `to=`, `limit=` (20) | Reads: the postings, newest first |
| `finance-ledger:accounts` | `limit=` (20) | Reads: the accounts with postings, their type and number of postings |
| `finance-ledger:rule-create` | `pattern=` and `account=` (required), `type=`, `tags=` (comma separated), `dry-run` | **Writes** one categorization rule note, with a saved state the app can restore; refused where the dialog would not save it |
| `finance-ledger:csv-check` | `csv=` (vault path inside the finance folder) and `account=` (id from the account file), both required | Reads: how many postings of a bank CSV are new compared with the CSV files already imported |
| `finance-ledger:rebuild` | `overwrite` (required to write), `dry-run` | **Writes:** rebuilds the journal and the generated notes from the CSV files, like the command in the app, and overwrites them |
| `finance-ledger:filter-preset-save` | `name=` (required), `from=`, `to=`, `counterparty=`, `account=`, `tags=`, `replace=yes`, `dry-run` | **Writes** a filter preset on this device; one of the same name with other values is replaced only with `replace=yes` |
| `finance-ledger:filter-preset-delete` | `name=` (required), `delete` (required to write), `dry-run` | **Deletes** a filter preset on this device |

`rule-create`, `rebuild`, `filter-preset-save` and `filter-preset-delete` write, all other commands only read; importing a CSV file stays in the app. `limit=` goes up to 1000; the counts and totals in the answer cover the whole list. Amounts carry the sign of `journal.ledger` (expenses positive, income negative); the sign and colour settings of the plugin are not applied. The answers carry financial data from your finance folder. Categorization rules count wherever they lie in the vault, as in the app, but a rule note is not named in an answer.

```text
$ obsidian vault=<vault> finance-ledger:tbc
Journal Money/Ledger/journal.ledger: 2 counterparties without a rule, 3 transactions, 90.10 EUR.
Bike Shop: 1 transaction, 80.00 EUR
Corner Bakery: 2 transactions, 10.10 EUR

$ obsidian vault=<vault> finance-ledger:balances limit=1 format=json
{"ok":true,"effect":"none","data":{"account_count":2,"total_eur":2867.9,"accounts":[{"account":"Aktiva:Giro","balance_eur":2897.9,"has_opening_balance":true,"as_of":"2026-03-01", …}], …}, …}

$ obsidian vault=<vault> finance-ledger:categories from=2026-04-09 to=2026-04-28 kind=income format=json
{"ok":true,"effect":"none","data":{"kind":"income","transaction_count":3,"row_count":2, …}, …}

$ obsidian vault=<vault> finance-ledger:rule-check pattern=corner format=json
{"ok":true,"effect":"none","data":{"open_matches":2,"classified_matches":0,"note":"Money/55-Categorizer-Rules/corner.md","note_exists":false,"pattern_taken":false,"savable":true, …}, …}
```

Without a finance folder every reading command answers `refused`; without a readable journal it answers `not-found` and names the path it looked at. Lines of the journal that the parser could not use are counted under `diagnostics`.

## Configuration

Settings → Community plugins → **Finance Ledger**:

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/settings.png" width="820" alt="The plugin settings: a help row, below it an Amount display section with a live preview showing income in green and expenses in red, a sign-convention dropdown, and three colour-scheme tiles (Classic selected, Monochrome, Inverted).">

- **Amount display**: sign mode (*intuitive*: income +, expenses − · *accounting*: raw, as in hledger) plus a colour scheme (classic / monochrome / inverted) shown as swatch tiles with a live preview. Cash flow follows the setting, balances stay sign-based; colour follows the account type and is orthogonal to the sign.
- Vault-relative paths to ledger, accounts, contracts and categorizer rules
- **Rule management**: what happens to a merged rule (mark as deprecated, delete, archive) and the archive folder (empty: `_Archive` inside the rules folder)
- `uv` binary path, with auto-detect fallback
- Filter presets (create, edit, delete — stored locally)

## Documentation

The full documentation lives in [`docs/`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/README.md):

- **[Getting started](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/getting-started.md)** — from the install to your first balance overview.
- **[Troubleshooting](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/troubleshooting.md)** — the exact message you see, what it means, what to do.
- **[Design system](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design.md)** — tokens and where they are wired.

## Design system

The plugin uses three layers:

- **Obsidian CSS variables** for layout, typography, borders and surfaces (theme-agnostic)
- **`--fl-*` tokens** for finance-specific semantics (credit/debit/TBC colours, account-type accents, money display, typed card top borders)
- the **KSP signal palette** as the foundation of the `--fl-*` tokens, with light-mode corrections for AA contrast

Wired into five views — balance overview, finance dashboard, ledger view, TBC triage and category overview. Money values carry `.fl-money` plus a sign colour, account chips a `data-type` outline, cards a `data-card` top border, status dots `.fl-txn-state`. The light-mode bridge dims the signal colours to keep AA contrast.

Detailed documentation: [`docs/design.md`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design.md) (high level plus wiring state) and [`docs/design/README.md`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design/README.md) (canonical token files).

## Mobile status

- **No desktop-only paths left (as of 2026-10-03):** the CSV import modal, the preview and the re-import all run inside the plugin. The Python subprocess and the Node filesystem access are gone, so the platform guards that went with them are gone too. ⚠️ Not yet verified on a physical phone or tablet — the code path is free of Node APIs and covered by tests, but the file picker on mobile has not been exercised.
- **Nothing is desktop-bound any more:** the journal, the account, contract, savings goal, report, category, payee, transaction-type, mandate and rule notes and the import report are all written by the plugin.
- **Mobile icons:** on iPhone and iPad some placeholder icons are still visible after the last icon fix — diagnosis is pending on a desktop with mobile dev tools.

## The companion importer

The Python CLI importer that produces the journal is a separate project and is **not published yet**. Its output in the vault lives under `<vault>/<financeRoot>/Ledger/` plus the note folders (German names, as the code expects them) `10-Konten`, `20-Verträge`, `30-Sparziele`, `40-Monatsberichte`, `45-Kategorien`, `55-Categorizer-Rules`, `60-Empfänger`, `70-Quartalsberichte`, `80-Jahresberichte` and `05-Bases`.

Everything the plugin needs beyond that journal — the built-in rebuild from CSVs — it does on its own.

### Output note schema (marker system)

Every note the importer writes (account, report, category, payee, rule) uses a marker pattern that protects user edits:

```
---
frontmatter
---
<user-editable header>

<!-- BEGIN: AUTO-GENERATED -->
auto section (tables, mermaid charts, bases embeds, cross-references)
<!-- END: AUTO-GENERATED -->

## 📌 Notes
user edit zone — untouched on re-runs.
```

On top of that: mermaid charts (pie for top categories, bar and xy-line for trends) and collapsible bases embeds inside `[!quote]` callouts.

### Budget layer

Monthly reports carry a budget section: target (12-month average) / actual / forecast (linear extrapolation) / difference / traffic light (🟢 below 90 % of target, 🟡 90–110 %, 🔴 above 110 %). A caveat warning appears when the average rests on fewer than 12 months.

## Build and deploy

```bash
npm install                # once
npm test                   # vitest run (wiring and bundle guard)
npm run build              # esbuild → main.js (repo root)
npm run dev                # esbuild --watch (inline sourcemap, no minify)
npm run deploy             # build + copy manifest.json, main.js, styles.css into a vault
```

`npm run deploy` copies into the target set through an environment variable:

```bash
export OBSIDIAN_PLUGIN_DIR="<vault>/.obsidian/plugins/finance-ledger"
npm run deploy
```

Then in Obsidian: Settings → Community plugins → turn off safe mode → enable **Finance Ledger**. On updates, run `npm run deploy` again and reload the plugin (toggle it off and on, or `Cmd+R`).

## Repository layout

| Path | Purpose |
|------|---------|
| `src/main.ts` | plugin shell: calls `mountFinanceLedger` |
| `src/vendor/` | vendored sources of `obsidian-kit` and `code-kit`; the whole plugin code is the app `src/vendor/kit-app/finance-ledger/`, maintained in obsidian-kit `src/apps/finance-ledger/` |
| `src/vendor/kit-app/finance-ledger/core/aggregator/openingBalances.ts` | as-of-aware parser for `opening_balances.ledger` |
| `src/vendor/kit-app/finance-ledger/core/aggregator/saldo.ts` | as-of-aware `computeSaldo` |
| `tests/` | wiring test and bundle guard; the feature tests live in obsidian-kit (`tests/apps/finance-ledger/`) |
| `docs/design/` | canonical design-system source of truth |
| `docs/design.md` | high-level design-system explanation |
| `styles.css` | generated from the vendored CSS constants (`npm run styles`) |
| `manifest.json` | Obsidian plugin manifest (id: `finance-ledger`) |
| `main.js` | esbuild output (not tracked, attached to releases) |
| `package.json` | npm scripts |
| `esbuild.config.mjs` | bundle config |
| `vitest.config.ts` | test config |
| `tsconfig.json` | TypeScript config |
| `AGENTS.md` | architecture conventions for coding agents |
| `CHANGELOG.md` | release notes |

## License

- **Code:** AGPL-3.0-or-later ([`LICENSE`](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE))
- **Documentation and prose:** CC BY-SA 4.0 ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE-DOCS))

Copyright © 2026 Johannes Kaindl.
