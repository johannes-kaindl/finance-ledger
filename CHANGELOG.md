# Changelog

All notable changes to the Finance Ledger plugin. Format after [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning after [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.19.0] — 2027-01-01

### Fixed

- Before a rebuild replaces `journal.ledger` and `opening_balances.ledger`, the plugin keeps their current versions, and the confirmation says so. The new command “Restore an earlier version of the journal or opening balances” brings them back. If a version cannot be kept or the kept versions cannot be listed, nothing is rebuilt. Beyond the usual thinning, the latest version of each file for each of its last 30 days with versions stays. So do, up to 30 per ledger file, the versions the plugin does not know to have written itself: changes by hand, including ones made while a rebuild was running or saved by restoring an earlier version. It notes its own versions in `kept-versions.json`; if that file is missing or unreadable, no version counts as its own and nothing is blocked (its own versions then share those 30 places).
- With no CSV in the statements folder, a rebuild leaves an existing journal as it is instead of writing an empty one, and the re-import buttons of the dashboard and the category view say that no CSV was found instead of reporting success.

## [0.18.7] — 2026-12-30
### Changed

- README, the guide and the plugin description now say which bank exports the import reads: **Excel (CSV-CAMT V8)** and the Visa card CSV of the German Sparkasse. The formats it reads are unchanged.
- The README now names the form a journal needs that you write yourself. The views leave out what is written differently, as before.
- The README now says that rebuilding the journal takes no snapshot of rule notes. It only renews the generated block in them.
- The explanation above the balances and the title of the column now say what is counted: transactions after the as of date. Those on that day are already part of the opening balance, as before. No number changes.

### Fixed

- An account number in `konten.yaml` belongs to the same transactions with or without spaces. Rebuild the journal once to move existing transactions to their account; the dashboard and *Balances* say so and offer it as long as it is needed. The balances of these accounts change with it, also through transfers between your own accounts. A rebuild writes `journal.ledger` anew from your CSV files and rules, and `opening_balances.ledger` from the opening balances in your account notes, so changes you made to those two files by hand are not kept; copy the files first if you made any. Notes keep the spelling from `konten.yaml`.
- If `konten.yaml` has no active account for a number in the CSV, the message after the CSV import and after the command *Rebuild journal* names the number and how many transactions it has, with `aktiv: false` behind it if the account is there but switched off. The dashboard and *Balances* show how many transactions are on the catch-all account for this reason. `finance-ledger:rebuild` at the CLI answers with `without_account`.
- A note that changes while a rebuild runs, or cannot be saved, stays as it is and is named; the rest goes on, and another rebuild catches it up. The CLI answers with `notes_not_updated`.
- Editing, merging, renaming or deleting a rule stops if its note has changed in the meantime.
- A mandate note keeps readable properties when the mandate reference contains a colon.
- The account number in the import report is always text.
- An account file that says `csv_schema: camt52` works like `sparkasse_camt52`, in the preview of the import dialog as well.
- In a narrow sidebar the amounts in the dashboard and in *Balances* stay inside the right edge. *Balances* names an account without the top level (`Assets:`), as the dashboard does, and breaks a long name into several lines; the full name is in the tooltip.
- A booking text with `|` or a line break no longer breaks the sample table of a contract note.
- A mandate reference with a quotation mark no longer breaks the properties of a contract note. Contract notes now write such a reference the way mandate notes do: a character that SEPA references do not allow becomes an underscore.
- The pattern in a rule note and the name of an imported file in the report always stay plain text.
- In the list of earlier versions of a statement CSV, the text of a row sits in the middle of the row.

## [0.18.6] — 2026-12-25

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.
- An account type behind a single space (`account Loan ; type: L`) no longer counts, because hledger reads it as part of the name. Put two spaces in front of the semicolon.
- The sum under the “Ledger” tab now follows “Sign convention” like the rows above it: with “Intuitive”, expenses are negative there too. If bank accounts are in the table as well, the sum stays the balance of both sides. This changes the display only. No sum in your existing notes changes, and there is nothing to check in them.
- If you use a chart of accounts in another language (expense root and the folder for uncategorized postings both renamed), the import now tags such postings `uncategorized` instead of `unkategorisiert`. The next import writes the new tag on your older postings too. Filters, saved filters and the import report treat both spellings alike. If you search the journal with `hledger` or another tool, look for both spellings.

### Fixed

- The import and the rebuild no longer rewrite `accounts.ledger`. Your own lines (commodity, comments, indented lines, order) stay as they are, and only missing accounts are added.
- `journal.ledger` and `opening_balances.ledger` now state that the decimal mark is a point. With a line of your own such as `commodity 1.000,00 EUR` in `accounts.ledger`, hledger could otherwise read 39.95 as 3995.
- A line `account Name  with two spaces` written by an earlier import made hledger refuse the whole file. The import corrects exactly these lines.
- Account names with a space at the edge, several spaces or a tab are written the way hledger reads them.
- The account view reads types the way hledger does, and it finds the note of an account whose name contains several or non-breaking spaces.
- Account suggestions for a rule no longer carry the comment that stands behind the account in `accounts.ledger`. In a rule saved with one, the comment is left out when booking.
- A rebuild no longer writes built-in personal accounts into `accounts.ledger`.
- Stored versions of a file now follow it when it is renamed or moved.
- In the import report, the name of a counterparty always stays plain text.
- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Command line: a control character in an answer can no longer clear the terminal or cover earlier lines.

## [0.18.5] — 2026-12-24

### Fixed

- A rebuild no longer writes built-in personal accounts into `accounts.ledger`; it declares the accounts from your configuration, rules and transactions and keeps every `account` line that is already there. Counters use the singular for one.

## [0.18.4] — 2026-12-24

### Fixed

- The rule preview counts matches per rule type, as the import does (paypal-sub rules match the PayPal text, substring rules skip PayPal postings and self transfers).

## [0.18.3] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs: the plugin description now says bank CSV import is built in, and the README says the CSV files you pick may lie outside the vault and are copied into the finance folder.

## [0.18.2] — 2026-12-22

### Changed

- README: the status section now describes the current state instead of the development history; the removed `uv` setting is no longer listed and the settings screenshot description is corrected.

## [0.18.1] — 2026-12-13

### Fixed

- A journal rebuild can no longer run twice at once (command, re-import buttons, CSV import, CLI); rule notes are stamped with local time instead of UTC and stay valid YAML with control characters in the note text.

## [0.18.0] — 2026-12-11

### Added

- Four new Obsidian CLI commands: `rebuild` (needs `overwrite`, has a dry run), `csv-check`, `filter-preset-save` (replacing needs `replace=yes`) and `filter-preset-delete`.
- The help row in the settings has a **Request a feature** button that opens a new GitHub issue.

### Changed

- Earlier versions of statement CSVs are kept up to 500 MB instead of being dropped silently above 50 MB.
- Kit pins move to obsidian-kit 0.149.0 and code-kit 0.123.0.

### Fixed

- The list of earlier statement CSVs no longer calls a file that it cannot compare line by line a binary file.
- The details column in the list of earlier versions is readable on the hovered row.

## [0.17.0] — 2026-12-10

### Added

- Command *Restore an earlier statement CSV*: brings back a statement CSV that an import replaced.
- CLI actions `postings`, `accounts` and `rule-create`.

### Changed

- Replacing a statement CSV during import now keeps the old version byte for byte first; if that copy cannot be saved, nothing is replaced.
- Kit pins move to obsidian-kit 0.145.0 and code-kit 0.120.0.

### Fixed

- Balances and category totals are summed and rounded with decimal arithmetic.

## [0.16.0] — 2026-12-06

### Changed

- **Settings page:** the settings open as one overview with four sub-pages: Rules, Storage, Appearance and Advanced. The finance folder is chosen from your vault's folders, and a Storage warning appears when the finance folder is empty. A trailing slash in a stored finance folder or rule archive folder is dropped when the plugin loads; your other values are kept.

## [0.15.0] — 2026-12-05

### Added

- **Rules tab** in the finance view: categorizer rules grouped by account with their matches in the journal, conflicts and incomplete rules on top. Edit a rule, merge two rules (the merged pattern becomes an alias; the merged rule is marked as deprecated, deleted or archived, new setting), rename an account in all rules, archive or delete deprecated rules. Every change asks first; afterwards the tab offers to rebuild the journal.
- Commands: open categorizer rules, rename account in rules, archive deprecated rules, delete deprecated rules, restore rules before the last change.
- **Earlier states**: restore the rule notes from before any change. Files changed since then (for example by rebuilding the journal) are only overwritten if you choose so, and are saved first. Runs that deleted rule notes are kept beyond the usual rotation (the newest 50).

### Changed

- Snapshots before rule changes are now saved per run in the plugin folder inside the vault configuration (`plugins/finance-ledger/snapshots/by-run/`), no longer under `<finance folder>/.fl-snapshots/`. Existing files there are neither deleted nor rewritten; they appear under *Earlier states* and can be restored from there.
- Saving a new rule writes values YAML-safely (patterns or accounts with special characters no longer break the frontmatter).
- A new rule whose pattern leaves no character for a file name (for example “€€”) is saved as `regel.md` instead of `Untitled.md`.

- The whole plugin code moved into the shared library (obsidian-kit, app `finance-ledger`); the plugin only vendors it. Nothing changes for you: same views, commands, command line actions, settings and notes.
- Kit pins move to obsidian-kit 0.131.0 and code-kit 0.109.0. Restoring an earlier state is hardened in the shared library: a restore never overwrites, deletes or moves files that are not UTF-8 text.

## [0.14.0] — 2026-12-05

### Added

- **Commands at Obsidian's command line interface** (Obsidian 1.12.2 or newer): `finance-ledger:status`, `finance-ledger:tbc`, `finance-ledger:balances`, `finance-ledger:categories` and `finance-ledger:rule-check`. All of them only read; lists are cut at `limit=` (20 without it), and `format=json` gives an answer for scripts. See "Command line" in the README.

### Changed

- The spacing of the block with the amount preview in the settings now comes from the shared building blocks (`SETTING_BODY_HOST_CSS`); the plugin's own rule is gone. The block sits a little closer to the top of its card.
- Kit pins move to obsidian-kit 0.126.0 and code-kit 0.105.0, including the shared command line binding (`cli-actions`, `cli-contract`).

## [0.13.0] — 2026-12-02

### Changed

- **Requires Obsidian 1.15.1 or newer** (was 1.8.7). The settings page is now drawn by Obsidian from the setting definitions only; the old rendering path for earlier versions is gone.
- **On a narrow tab bar (under 400 px, a phone) the tabs show their icon only**, so more of the five tabs stay on the bar; each tab keeps its name for screen readers and the tooltip.
- Kit pins move to obsidian-kit 0.116.0 and code-kit 0.97.0.
- **Ctrl/Cmd-click on a note link in the ledger, balances and to-classify views and on a base button of the dashboard opens it in a new tab**; a base file that is missing is reported by name instead of an empty file being created.
- If Obsidian cannot open the plugin settings from an empty view, a message says where to find them.
- The ledger filter and its presets are stored through the shared device store: a damaged stored value falls back to the default and is logged to the console instead of being taken over silently.

### Fixed

- The description and preview under "Amount display" in the settings sit inside the card with the same padding as the other rows instead of touching its edge.
- Category and payee notes are found when the file system reports their folder name with decomposed umlauts (as macOS and iOS can).
- Icons are drawn as line icons again instead of solid blobs, so the tabs of the icon-only tab bar can be told apart.

### Removed

- Two one-time migrations from before the first public release (old filter keys, an old default folder). Nothing changes for installations from the community store.

## [0.12.0] — 2026-12-01

### Changed

- **The command is now called *Import CSV*** (was *Finance: import CSV*): Obsidian already puts the plugin name in front of it in the command palette. The ribbon icon keeps its name.
- **A new categorizer rule note is created through the shared obsidian-kit `createNote`** (kit pins obsidian-kit 0.115.0, code-kit 0.96.0): two rules created at the same moment can no longer overwrite each other's note, and a missing rules folder is created. A rule whose file name is already taken is still reported as an error instead of being numbered, because the name is also the rule's slug.
- Kit pins move to obsidian-kit 0.108.0 and code-kit 0.88.0; the vault port, the CSV import and the account/contract config use the Kit `ensureDir` and `asStringArray` instead of their own copies. The CSV import now also creates a missing parent of the transactions folder.
- **The tab bar stays on one line; tabs that do not fit sit behind a "More tabs" menu.** On a phone the tabs wrapped into several rows; now the active tab is always visible and the rest opens in the native menu (obsidian-kit 0.107.0).

## [0.11.1] — 2026-11-24

### Fixed
- **A value with a line break no longer stops the write of a note's properties.** The kit's property writer used to refuse such a value and the import ended with an error for that note; it now writes the value quoted on one line and reads it back unchanged, for single values and for list entries (obsidian-kit 0.96.0).

### Changed
- Kit pins move to obsidian-kit 0.106.0 and code-kit 0.87.0.

## [0.11.0] — 2026-11-19

### Added

- `kategorien` in `konten.yaml` sets the folder names of the report categories below the expense root (category key → folder, for example `lebensmittel: Groceries`). The default stays the German list. A chart of accounts with English folders (`Expenses:Groceries`) now lands in the reports, budgets and category notes under the right category instead of under *Sonstiges*; the front matter fields of the reports do not change, and the import creates its own accounts (bank fees, catch-all) under the chosen folder names.

## [0.10.0] — 2026-11-18

### Added

- The type of an account (asset, liability, income, expense, equity) now comes from the chart of accounts, not from the German name prefix. A `type:` tag on an `account` line in `accounts.ledger` decides; without a tag the root of the name does, in German as before and now in English as well (`Assets`, `Liabilities`, `Income`, `Expenses`, `Equity`). Existing German charts behave exactly as before.
- `kontowurzeln` in `konten.yaml` sets the root names under which the import creates its own accounts (catch-all, bank fees, interest, opening balance, clearing account for transfers). The default stays German, and for other roots the import writes the matching `type:` tags into `accounts.ledger`.

### Changed

- The account placeholder in the categorizer-rule dialog follows the interface language (`Expenses:...` in English).

## [0.9.1] — 2026-11-15

### Fixed

- Front matter is only written when Obsidian can read it; notes whose front matter Obsidian shows as “Invalid properties” stay untouched (before, the plugin wrote into them without the property becoming visible). A block list with a blank line or a comment line inside (for example `ledger_accounts` of a category note) no longer leaves the rest of the list behind as the value of the key before it when the import updates a note (kit `frontmatter-patch` 0.94.0).

### Changed

- Shared building blocks updated to obsidian-kit 0.94.0 and code-kit 0.73.0.

## [0.9.0] — 2026-11-14

### Changed

- Generated notes take four more steps toward the vault note types: category notes carry `ausgabengruppe` instead of `lebensbereich`, mandate notes no longer write `vertrag_link: null` (the key appears once a contract is found), `created` and `updated` carry a time (`2026-11-14 00:00:00`, as the reports already did), and an IBAN is no longer taken as a contract number: some building societies enter the payer's IBAN as the mandate reference, which landed in `aktenzeichen`. `scripts/migrate-note-schema.mjs` brings existing notes up to date (dry run by default); a base that reads `note.lebensbereich` must read `note.ausgabengruppe` after that.

### Fixed

- Re-importing a note whose list field (accounts, tags) held a blank line or a comment inside the list left the rest of the old list behind and glued it to the field before it. The kit's frontmatter writer (0.89.0) now finds the end of such a value correctly.

## [0.8.0] — 2026-11-12

### Changed

- Generated notes (accounts, contracts, savings goals, reports, categories, recipients, mandates) now follow the vault note types: `status` is written as `evergreen` / `in-arbeit` instead of `🌿 Evergreen` / `✏️ In-Arbeit`, the contract number is written as `aktenzeichen` (the contract table reads `=this.aktenzeichen`), and fields nobody reads are no longer written: `priority`, `sticker`, `aggregat_base`, `sicht`, `abgeschlossen_am`. Existing notes keep their fields; `scripts/migrate-note-schema.mjs` brings them up to date (dry run by default). A `sticker` key in `konten.yaml`, `vertraege.yaml` or `sparziele.yaml` is ignored; `sparziele.yaml` no longer requires it.
- The "Save filter preset" name dialog now comes from the shared building block (obsidian-kit `prompt-text`): an empty name keeps the dialog open instead of doing nothing, the text is trimmed, and the buttons sit in the native button row (Cancel left, OK right).

### Fixed

- The "Property for the project link" setting no longer accepts `null` (any spelling): Obsidian reads a front-matter key `null` as an empty key, so the link to the project note would have vanished from the notes. It falls back to `projektbezug` like other unusable names.
- A deposit that no rule has classified (it lands on an `Ausgaben:Unkategorisiert:…` account) no longer counts as a negative expense in the reports, which inflated the balance and the savings rate. It now appears as its own row "Unklassifizierte Eingänge" in the key-figures table. Expense accounts outside the category list are counted under "Sonstiges" instead of being dropped from the totals.
- Percentages in the generated reports (savings rate, category shares, total row) now use a decimal comma and a space before the sign, like the amounts: `32,5 %`, `100,0 %` instead of `32.5 %`, `44.3%`, `100%`. The machine values in the front matter (`sparquote_prozent`) keep the decimal point.

## [0.7.0] — 2026-10-26

### Added

- **A setting for the property that links new finance notes to the project note** ("Property for the project link", under Vault paths). The import has always written `projektbezug`; if your vault uses another name, for example `projekt`, set it once and every note the import creates from then on carries that property. The default stays `projektbezug`, so nothing changes for existing setups, and notes that already exist keep the property they have.

### Changed

- The README image of the To-classify tab is retaken and now shows the total row below the four transactions, as its description says; the previous image ended above it (and the recording recipe showed empty space instead).

## [0.6.3] — 2026-10-25

### Changed

- Shared building blocks updated (obsidian-kit 0.70.0 → 0.71.0). The list the import owns in existing notes (`ledger_accounts`) is now written by the kit's `frontmatter-patch` (`listStyle: "block"`) instead of a local copy. Checked against your 17 category notes: the result is byte for byte what the local copy wrote.

### Fixed

- Links written into a note's properties are now real links. The import wrote `projektbezug`, the account link of a contract (`abbucht_von`), the account link of a savings goal (`gespart_auf`) and the contract link of a mandate (`vertrag_link`) as `- [[…]]`, which Obsidian reads as a nested list and not as a link (no entry in the note's links, no backlink at the target). They are now written quoted, `- "[[…]]"`. This applies to notes the import creates and to the `vertrag_link` of notes it updates. Notes you already have keep their `projektbezug` as it is; the import does not rewrite it.

## [0.6.2] — 2026-10-25

### Changed

- Shared building blocks updated (obsidian-kit 0.63.0 → 0.70.0, code-kit 0.31.1 → 0.37.5). Every module this plugin uses is unchanged apart from its origin stamp, so nothing looks or behaves differently. The releases in between changed other modules (model bar, chat window, role `search-only`, `folder-scope`, word diff and CriticMarkup, crop dialog) that the plugin does not use.
- Writing the import's own fields into existing notes now uses the shared building block of the kit (`frontmatter-patch`) instead of a local copy. Values keep their form in your vault: amounts keep their trailing zeros (`53240.00`), empty opening balances stay `null`, the creditor ID keeps its quotes, and a second import with unchanged data touches no note.

### Fixed

- A field the import appends to a note with Windows line endings (CRLF) now gets CRLF as well. Before, the new line was written with a bare line feed in front and a doubled carriage return behind it, which left that note with mixed line endings after every import that added a field.
- When the import replaces one of its own fields and the old value runs over several lines (an indented continuation), the continuation lines are replaced with it instead of staying behind as stray lines.

## [0.6.1] — 2026-10-18

### Fixed

- 0.6.0 was tagged but never published on GitHub: the release build ran the tests before building `main.js`, and one test needs the built file. The build now runs first. 0.6.1 contains everything listed under 0.6.0.

## [0.6.0] — 2026-10-18

### Added

- **Category, payee and transaction-type notes are written by the plugin.** Every import and journal rebuild now writes `45-Kategorien/<category>.md` (one per main category with transactions), `60-Empfänger/<payee-account>.md` (every payee with at least 5 transactions or 200 €, bank-internal items and self-transfers left out) and `50-Tx-Typen/<class>.md` (one per transaction type), each with all-time figures, a quarterly or monthly trend, the top 10 and the links to the reports. No Python needed. On a 293-transaction test set all 41 notes match the Python importer byte for byte.
- The "Rebuild journal" notice names the number of these notes ("41 category/payee/transaction-type note(s) written"); nothing is listed when no note changed.

- **Mandate notes are written by the plugin.** One note per SEPA mandate reference (`50-Mandate/<reference>.md`) with the overview, the ten latest transactions, an active/inactive flag (last transaction at most 35 days ago) and a link to the contract note whose `mandats_id` matches; the link is refreshed when a contract appears later.
- **Rule notes get their body from the plugin.** Under the generated block of each categorizer rule note (`kategorie: categorizer-rule`) the import writes the rule overview and up to five matching transactions; the rule's frontmatter and everything below the block stay untouched. The notice names the numbers ("2 mandate note(s) written", "19 rule note(s) updated").

- **Savings goal notes are written by the plugin.** A new file `sparziele.yaml` in your finance folder (optional; `gespart_auf_konto` is an `id` from `konten.yaml`) lists your goals; each one gets `30-Sparziele/<file>.md` with target, rate, time to goal and four rate scenarios. An existing note with a generated block only has that block replaced — your frontmatter (including `aktueller_stand_eur`) and everything below the block stay; an existing note **without** a generated block is left alone and named in the notice. The old one-time conversion of such notes (`--all-sparziele-bodies`) is not part of the plugin.

- **The import report is written by the plugin.** `Ledger/import_report.md` (next to the journal) lists the transactions per account, the per-account check, TBC and uncategorised bookings (with the share of the volume), PayPal and self-transfers, the contract and account notes and data-quality hints measured from your bookings (`NOTPROVIDED`, pending bookings). An existing report keeps `created` and your part below the block. Compared with the Python importer it no longer carries two hints that described the author's data ("opening balances missing for all 5 accounts", "Visa data only from 2026-01"), and its account and contract links no longer break the table row.

### Changed

- **Text from bank data can no longer open or close the generated block of a note:** a marker inside it is replaced by "(marker removed)", so the next import does not trip over it.
- **Generated notes: a quoted marker no longer stops the import.** The search for the generated block now comes from the shared kit (`marker-zone`). An `END` marker without a `BEGIN` before it, also in front of a complete block, is read as your own text (a quotation) instead of aborting; an `END` after the block belongs to your part. Still refused with a readable message: a `BEGIN` without an `END`, and a second `BEGIN` inside the block (it would have swallowed your text up to the real block on the next run).
- Internal: obsidian-kit 0.63.0 and code-kit 0.31.1 (text from bank data in table cells is made safe by the kit's `neutralizeCellText`, replacing three local copies; no visible difference). The releases in between (Claude API, copy button on thinking blocks, slash menu, path and folder helpers, Daily Notes reader) touch modules this plugin does not use.
- **A note that already exists is updated in place**, like the reports: figures, the account list of a category, `updated` and `generated` are rewritten and the generated block is replaced; your own tags, fields, the `created` date and everything you wrote below the block stay. The Python importer rewrote the whole frontmatter and set `created` to today on every run.
- A category note's info box carries the category name ("Wohnen — all-time aggregate"). The Python importer titled it with the name of the last top-10 payee.
- Text from bank data (payee names, purposes) can no longer break a table or inject markup: line breaks become spaces, brackets and backticks are dropped, `<`/`>` become entities, the pipe is escaped.
- **"Copy terminal command" no longer asks the Python importer for these notes** (`--all-kategorie-notes`, `--all-empfaenger-notes` and `--all-tx-typ-notes` and the mandate and rule-body flags are gone from the command); it no longer builds any note type; the Python importer is not needed for notes any more.

## [0.5.0] — 2026-10-16

### Added

- **Monthly, quarterly and yearly reports are written by the plugin.** Every import and every journal rebuild now writes a report for each month, quarter and year that has transactions (`40-Monatsberichte`, `70-Quartalsberichte`, `80-Jahresberichte`), with the three views (all accounts, private, rental), category tables, the budget overview with traffic lights, the top payees and the quarter/year breakdown. No Python needed. On a 293-transaction test set they match the Python importer byte for byte.

- A payee name with `|`, `[` or `]` (bank data you do not control) no longer breaks the report's top-payee table; brackets are dropped and the pipe is escaped.
- The "Rebuild journal" notice names the number of reports written ("12 report(s) written"); nothing is listed when no report changed.

### Changed

- **A report that already exists is updated in place.** Only its figures, `updated` and `generiert_aus_ledger_am` are rewritten and the generated block is replaced; your own tags, fields, the `created` date and everything you wrote below the block stay. The Python importer rewrote the whole frontmatter and set `created` to today on every run. Reports whose content did not change are not rewritten.
- **Without an account of role `vermietung`** the reports show only the overall view instead of failing; the private and rental sections are left out.
- **"Copy terminal command" no longer asks the Python importer for the reports** (`--all-aggregates` is gone from the command), since a Python run afterwards would overwrite the plugin's reports; it still builds the category, payee, transaction-type and mandate notes.
- The share column in the category tables rounds a tie to the even digit like the Python importer did (12.25 % shows as 12.2 %, not 12.3 %).
- The importer repository setting and its documentation name the right repository (`26-011-finanzplan-importer`); the old link led nowhere.

## [0.4.0] — 2026-10-14

### Changed

- **Ask before overwriting.** "Rebuild journal" (command, and the re-import buttons in the dashboard and the triage tab) now asks first: it rewrites `journal.ledger`, `accounts.ledger` and `opening_balances.ledger` from the CSVs. The CSV import asks when a file with the same name is already in the statements folder, naming the files; the old version is not kept. Cancel does nothing.

- **Amounts follow the interface language.** With Obsidian set to English, amounts and the "last re-import" time are now written the English way (`−€1,234.50`) instead of always the German way (`−1.234,50 €`). German stays as it was.
- **Empty views point the way.** A panel that has nothing to show (plugin not set up, no `journal.ledger` yet) now offers one button: "Open settings" or "Import CSV". The "journal not found" lines had no styling at all before.
- **Accessibility.** The Expenses / Income / All buttons in the category overview report their state (`aria-pressed`, plus a bold active button). The ledger's column headers show an arrow for the sorted column, announce it (`aria-sort`) and can be sorted with the keyboard (Enter or Space).
- The "Importer running… 30–60s" banner and the "(no stderr)" placeholder in the re-import error dialog were left over from the Python importer; they now say "Rebuilding journal…" and "(no details)". The button label while rebuilding reads "Rebuilding…". The "TBC" marker in the balances table is a translatable string now.

### Fixed

- Dashboard, card "Top 3 categories": the category name and its amount were glued together on one line (since 0.3.1, when the dotted underline moved to a border). They are a row again, name left and amount right.
- The dashboard's "top categories of the current month" card used the UTC month. In the first hour of a month (local time) it still showed the previous month; it now uses your local month.

### Added

- **Categories: period filter.** The category overview can be limited to a period: this month, last month, this quarter, this year, last year, or a free date range (both ends included). Without a period it still counts everything. The share column and the volume are computed over the chosen period only, and clicking a category opens the ledger with the same period, so the numbers match.

### Fixed

- The settings tab named two different fields "Accounts file" / "Konten-Datei" right below each other. The field for the ledger's `accounts.ledger` is now "Account chart file" ("Kontenplan-Datei"); "Accounts file" stays the `konten.yaml` import configuration, as the documentation calls it.

### Changed

- Internal only, nothing changes for users: the aggregation core of the reports (category totals, savings rate, top payees, budget per category with traffic light and forecast) is ported from the Python importer (step E4 of the importer port) with its tests. Nothing calls it yet; the reports themselves follow in E5 to E7.
- Internal only, nothing changes for users: the vendored kit modules move to obsidian-kit 0.60.1 and code-kit 0.27.1 (the files are identical apart from their origin headers; none of the skipped kit releases reaches this plugin's users). The clock for "today" now comes from the shared `local-stamp` module (same local day as before; a test now covers the hour after midnight).

## [0.3.3] — 2026-10-12

### Changed

- **Snapshot retention now comes from the shared library** (code-kit 0.24.0, `rotation`) instead of a local copy. The policy and the selection are the same (six newest of today, plus the oldest of each of the last seven days, four weeks and six months); the golden tables moved with it. Two edge cases changed, both towards keeping more: a file name with a timestamp that is not a real date (month 13) used to be rolled over to another day and could be rotated away, now it stays; and only files named exactly `rules-<timestamp>.json` take part in the retention (before, any `<prefix>-<timestamp>.json` did). Backup copies and sync conflict copies such as `….json.bak` or `… (1).json` stay untouched, as before.
- Internal: the vendored kit modules moved to obsidian-kit 0.57.0 and code-kit 0.24.0 (`i18n`, `sha256` and `clipboard` now come from code-kit; no change in behaviour, the files are identical apart from the origin header), and the test setup uses the kit's window-timer shim. Nothing else in obsidian-kit 0.28.0–0.57.0 or code-kit reaches this plugin's users: the other vendored modules (`callout`, `frontmatter`, `confirm`, `hub`, `folder-suggest`, `help-setting`) are unchanged, and `settings_walker` only gained an extra function this plugin does not call.
- The installation section of both READMEs now names the community store as the recommended route. It still said the plugin was not distributed there, which has not been true since the return to GitHub on 2026-09-24 (the plugin is listed in `community-plugins.json`). The sideloader catalog and the manual route stay as alternatives.

## [0.3.2] — 2026-10-03

### Changed

- The changelog is now written entirely in English.
- Internal design notes moved out of the repository; the user documentation is unchanged.

## [0.3.1] — 2026-10-03

### Fixed

- **Store CSS lint, second attempt: the dotted underline now runs through `border-bottom` instead of the text decoration.** The rescan of 0.3.0 reported the same feature again — and on **four** lines instead of two, namely the two longhands into which 0.3.0 had split the shorthand. Measured (`web-features` + `@mdn/browser-compat-data`): the lint rates a web feature as a whole and reports every use as soon as **one** sub-feature is listed as incomplete — here the line thickness, which was never set in the stylesheet. Splitting it up could therefore not help; it doubled the report. The replacement uses the "borders" feature, which carries no incomplete sub-feature, plus `display: inline-block`, so the line ends at the text instead of running across the full card width. The dotted look is back, which 0.3.0 had given up in favour of a solid line.

## [0.3.0] — 2026-10-03

### Changed

- **The importer subprocess is gone — the plugin no longer loads any Node module.** The import dialog, the duplicate-check preview and re-import no longer start the Python importer; they run inside the plugin. This removes both behavior warnings from the Obsidian store review (`Shell Execution` via `child_process`, `Direct Filesystem Access` via Node `fs`). Measured against the public scorecards: `medium` findings pull down the review grade, recommendations (`info`) cost nothing — all four store plugins with `child_process` that were checked sit at `Caution` or `Risks`.
- **The preview parses the chosen file itself** (`core/import/preview`) instead of creating a temporary copy outside the vault. The copy only existed because a Python process needs a file path; the content is already available in the dialog's `File` object. A file of the same name stays out of the duplicate comparison: anyone who picks an already stored CSV again should see its content and not "everything is a duplicate".
- **The account list comes from `konten.yaml` in the vault** instead of from `list-konten` in the subprocess. The dialog therefore no longer needs a checkout of the importer repo.
- **No more platform locks:** ribbon icon, command, dialog, preview, re-import and the dashboard quick actions are available on every platform. The locks hung on the subprocess. ⚠️ Not yet measured on a physical mobile device.
- **Store review CSS lint:** `ui-monospace` removed from the font fallback chain (not supported by Obsidian 1.7.4) and `text-decoration: underline dotted` split into the longhands `text-decoration-line`/`-style` (shorthand only partially supported).

### Added

- **Snapshot before every rule write**, kept by grandfather-father-son: the six newest of today, plus the oldest of each of the last seven days, four weeks and six months. The state is stored as JSON under `<finance folder>/.fl-snapshots/`; files without a timestamp in their name are never deleted. The selection is a pure function (`core/snapshot/gfs-retention.ts`), its golden table checked against an independent reference calculation.
- **The copyable importer command now carries the environment and the report flags.** Without `FINANCE_VAULT` the importer writes into its own fallback folder — with exit code 0. Since the reports and dimension notes are only produced in the CLI until the port stages E4–E7 are finished, this command is the way there.
- **Guard against Node modules in the bundle:** `tests/bundle.test.ts` checks the built `main.js` against the complete `builtinModules` list, in both loading forms and with a control check that the search pattern matches.

### Removed

- **The git auto-backup before rule writes.** It never ran: the only way to it was an `options.vaultPath` that no production caller set — 111 lines of code and nine green tests for a backup that did not take place in the product. The replacement is the snapshot through the vault API, which actually runs.
- The settings **Importer timeout** and **Path to the uv binary**. Both belonged to the subprocess. **Importer repo path** stays — it feeds the copyable command; an existence check of the path no longer takes place (it would be Node access for a display).

## [0.2.2] — 2026-10-02

### Fixed

- Store review of 0.2.1: `styles.css` carried a stray `` `.trim(); `` line after the hub styles (CSS lint error). Removed.
- Store review of 0.2.1: the CSV preview's temporary-copy helper loaded `fs/promises`, `os` and `path` without a `Platform.isDesktop` guard; the scanner reported the three dynamic imports as warnings. The helper now exits early on mobile like the importer and the git backup already do.
- Store review of 0.2.1: the build no longer depends on the `builtin-modules` package; the list of Node built-ins comes from `node:module`. The bundle is unchanged.

## [0.2.1] — 2026-10-02

### Added

- The GitHub release now also carries a ready-to-unpack `finance-ledger.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

## [0.2.0] — 2026-09-26

### Added

- **Help row at the top of the settings** with links to the documentation and the issue tracker (kit `help-setting`, `obsidian-kit` 0.43.0).

### Changed

- **Settings tab switched to `getSettingDefinitions()`** (`kit-obsidian/settings_walker.ts`, obsidian-kit@0.37.1 vendored). From Obsidian 1.13 on, all fields now appear in the settings search — before, `eslint-plugin-obsidianmd` flagged this as a real capability gap, not just a convention finding. Live preview and color-scheme tiles stay as native `render` hatches (part of the declarative API since 1.13.0, not a deviation). Visible consequence: the sections now show native separator lines between the rows (`docs/images/settings.png` re-recorded).
- `SettingsAccessor`/`Accessor` (`main.ts`) gain a synchronous `getData()` — Obsidian calls `getSettingDefinitions()` without await; reloading `data.json` on every tab open was only historical anyway (the settings have been in memory since `onload()`).

## [0.1.1] — 2026-09-03

### Fixed

- **Settings tab renders everything twice on the second open.** `display()` emptied the container synchronously but renders asynchronously after loading the settings — if Obsidian calls `display()` several times on open, both passes wrote into it (8 sections instead of 4). On the very first open the bug was invisible. Fixed with a render counter; checked against a running Obsidian.
- **Multi-line hint texts in generated contract notes broke out of their callout.** `note_extra_warning` and `rolle_beschreibung` were put into the template with only one `> `, so everything from the second line on stood as bare text next to the callout. Fixed by switching to the kit version of `wrapCallout` (obsidian-kit 0.27.0), two regression tests.

### Changed

- **The README is now English-canonical**, the German version sits next to it as `README.de.md` (both with a language switcher). Plus a sixth image showing the settings tab.
- **Four modules from `obsidian-kit` 0.27.0 vendored** (`callout`, `sha256`, `clipboard`, `hub`) instead of local re-implementations; three older pins updated. No behavior difference apart from the fixes above.

## [0.1.0] — 2026-08-20

First published release. Bundles the entire pre-release development (slices 1–10, F15 design wiring, F1/F2, hub migration and the built-in CSV import) into one consolidated first version.

### Added

- **Finance hub** (`FinanceHubView`) — ONE view with a tab bar instead of five single views; mount-once panels (filter/scroll survive tab switches), panel navigation via a late-bound callback.
- **Built-in CSV import** — complete TypeScript port of the importer core (CSV parser CAMT52/Visa, categorization, journal/accounts/opening-balances writers), mobile-capable without Node APIs; money arithmetic via decimal.js with commercial rounding; kept byte-identical to the Python reference by a parity check.
- **Master-data writing** — account and contract notes with marker idempotency and surgical line patching: user fields (`anfangssaldo_eur`, `created`, own sections) survive every import run.
- **i18n DE/EN** — automatically follows Obsidian's language setting (`getLanguage()`); EN canonical, DE complete.
- **Sign and color display** (F1) — `formatMoneyAmount` with configurable color schemes via theme variables, settings tab with dropdowns and color swatches.
- **Account auto-detect in the import modal** — mapping CSV file → account via digit comparison (leading zeros, masked card numbers), format diagnosis with understandable hints instead of a traceback.
- **Ledger viewer** (`LedgerView`) — filterable and sortable transaction table with click navigation and totals footer; hledger subset parser + account resolver (frontmatter crawl on `ledger_account`).
- **Balance overview** (`SaldoOverviewView`) with `aggregateAccountSaldos` and as-of-aware balance calculation (`opening_balances.ledger`): "as-of" column and TBC marker for accounts without a recorded opening balance.
- **Category overview** (`CategoryOverviewView`) with hierarchical `aggregateCategoryTotals` (modes expenses/income/all, share %).
- **TBC triage** (`TBCTriageView`) + categorizer rule modal with live conflict check and match counter; rule loader/writer (vault notes as source of truth); account suggestions via datalist type-ahead; git auto-commit backup before every write access (lock retry + detached-HEAD detection).
- **Re-import** — importer CLI subprocess spawn with UI lock, counter reset and configurable `uv` path (auto-detect fallback).
- **CSV import modal** (`ImportCSVModal`) — multi-file picker, anti-dup preview, account mapping by IBAN suffix.
- **Finance dashboard** (`FinanceDashboardView`) — five cards (balance, last activity, quick navigation, quick actions, top categories) + ribbon icon.
- **Filter presets** — filter-state persistence and preset CRUD; deep link `obsidian://finance?mode=…&filter=…` (`applyStoredState`) for external control.
- **Mobile readiness** — `Platform.isMobile` guards, graceful degrade for desktop-only features, `manifest.json` with `isDesktopOnly: false`.
- **Design system** — KSP signal palette + finance tokens + light-mode bridge in `styles.css` (`--fl-*`), utility and component classes (`.fl-money`, `.fl-acct-chip`, `.fl-txn-state`, `.fl-card` as well as view structure classes); `docs/design/` as token source of truth, `docs/design.md` as architecture doc.
- **Tolerant output reading** — the plugin reads extended importer output schemas (tx-type/mandate/life-area notes, detail-page wikilinks) without code changes.

### Changed

- Plugin ID gradually renamed to `finance-ledger` (formerly `26-011-finanzplan` → `finance`); manifest + deploy target. The ID is permanent after community submission.
- URI query param `action` → `mode` (`action` is reserved by the Obsidian API).
- Styling fully moved into class-based `styles.css` (no inline styles anymore) — conforms to the Obsidian plugin guideline.

### Fixed

- Mobile load: top-level `node:` imports converted to dynamic, desktop-guarded imports (prevented plugin load failure on mobile).
- Modal slug pre-check before submit (avoids a late `file already exists` error).
- TBC filter differentiates by `existing-rule-match` (no pseudo-TBC counterparties).
- `uv` binary path setting + auto-detect fallback (fixes `ENOENT` in the macOS renderer PATH).
- Mobile SVG icon hardening (`fill: currentColor` + explicit `display`) against icon placeholders on iOS.
