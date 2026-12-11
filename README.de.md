# Finance Ledger

> [🇬🇧 English](https://github.com/johannes-kaindl/finance-ledger/blob/main/README.md) · 🇩🇪 Deutsch

Obsidian-Plugin, das hledger-Journale als filterbare Tabellen mit Saldo- und Kategorie-Dashboards, Transaktions-Triage und Categorizer-Rule-Verwaltung rendert — gespeist von einem begleitenden Python-Importer.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/finance-ledger?label=release)](https://github.com/johannes-kaindl/finance-ledger/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%20%7C%20Desktop%2BMobile-lightgrey)

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/hero.png" width="640" alt="Obsidian mit geöffneter Konto-Notiz links und dem Finance-Hub rechts: eine filterbare Buchungstabelle mit Datum, Empfänger, Konto-Chips, Beträgen und Tags.">

> Plugin-ID: `finance-ledger` (bis 2026-06-10: `finance`).

## Status

**Stand 2026-10-18 — Importer-Port abgeschlossen (E6, E7):** Der eingebaute Import schreibt jetzt jede Notiz, die der Python-Importer geschrieben hat: Kategorie- (`45-Kategorien`), Empfänger- (`60-Empfänger`) und Tx-Typ-Notizen (`50-Tx-Typen`), Mandats-Notizen (`50-Mandate`), Sparziele (`30-Sparziele`, aus einer optionalen `sparziele.yaml`), die Rümpfe der Categorizer-Regel-Notizen und den Import-Report (`Ledger/import_report.md`). Auf einem Testbestand mit 293 Buchungen stimmen alle 11 Notiz-Ordner, das Journal und der Report mit dem Python-Importer überein (`npm run parity`; bekannte, gewollte Unterschiede stehen im Changelog). Vorhandene Notizen werden nachgezogen und verlieren nie eigenen Text. Der Python-Importer wird für nichts mehr gebraucht.

**Stand 2026-10-16 — Importer-Port, Etappe E5:** Der eingebaute Import schreibt jetzt auch die Monats-, Quartals- und Jahresberichte (`40-Monatsberichte`, `70-Quartalsberichte`, `80-Jahresberichte`) — ohne Python. Sie stimmen auf einem Testbestand mit 293 Buchungen (13 Monate, 5 Quartale, 2 Jahre; `npm run parity`) Byte für Byte mit dem Python-Importer überein. Anders als der Python-Importer zieht das Plugin einen vorhandenen Bericht nach, statt ihn zu ersetzen: eigene Tags, Felder und Notizen bleiben, `created` bleibt.

**Stand 2026-08-17 — Importer-Port, Etappen E0–E3:** Der eingebaute Import erzeugt `journal.ledger`, `accounts.ledger`, `opening_balances.ledger` **und** die Konto- und Vertrags-Notizen — ohne Python. Dabei fasst er nur an, was er selbst erzeugt hat: `anfangssaldo_eur`, `created`, fremde Frontmatter-Felder und alles unterhalb des `AUTO-GENERATED`-Markers überleben jeden Lauf. Belegt durch `npm run smoke:gui` gegen ein laufendes Obsidian (21/21; Gegenprobe mit ausgebautem Patch-Pfad 15/20). Berichte und Dimensions-Notizen (E4–E7) kamen damals noch aus dem Python-Importer, gefahren im Terminal.

**Stand 2026-10-03 — der Subprozess ist vollständig weg:** Import-Dialog, Anti-Duplikat-Vorschau und Re-Import starten den Python-Importer nicht mehr. Das Plugin lädt überhaupt kein Node-Modul mehr (`tests/bundle.test.ts` bewacht das gebaute `main.js`) — genau das führt der Obsidian-Store-Review als *Shell Execution* und *Direct Filesystem Access*.

**Davor, Stand 2026-08-04 — Etappen E0+E1:** Der CSV-Import läuft **im Plugin selbst** (TypeScript, ohne Python-Subprozess). Belegt per Byte-Vergleich gegen den Python-Importer über echte Daten: `journal.ledger` identisch (1.576 Buchungen, 12 CSVs). Wiederholbar mit `npm run parity`.

**Stand 2026-06-10 (nach Phase 1 des Publikations-Tracks):** Slices 1–10 und das F15-Design-System gemergt. Mobile-Readiness (`Platform.isMobile`-Guards) und Design-System (KSP-Palette + Finance-Tokens + Light-Mode) integriert.

**Slice-10 Detail-Pages-Layer:** Der Importer schreibt 7 zusätzliche Wikilink-Achsen, 2 neue Notizklassen (Transaktionstypen + Mandate) und eine Lebensbereich-Schicht in den Vault. Plugin-Code unverändert (tolerant gegen erweiterte Notizschemas).

**Tests:** die Fachtests laufen in obsidian-kit (`tests/apps/finance-ledger/`), Verdrahtung und Bundle-Wächter hier. **Bundle-Größe:** ~295 kB (`main.js`).

## Funktionen

### Ansichten

- **Ledger Viewer** — sortier- und filterbare Tabelle aller Buchungen aus `journal.ledger`, mit Klick-Navigation zu Kategorie-, Konto- und Empfänger-Notizen
- **Saldo-Übersicht** — **Stand-Am-aware**: zeigt `Anfangssaldo (Stand-Am pro Konto) + Buchungen nach diesem Datum`. Buchungen vor dem Stand-Am werden gefiltert, damit der Bootstrap-Ablauf nichts doppelt zählt. Konten ohne `anfangssaldo_eur:` bekommen einen TBC-Marker.
- **Kategorie-Übersicht** — hierarchisches Aggregat aller Kategorien mit Anteil in Prozent, für einen frei wählbaren Zeitraum (dieser Monat, letzter Monat, dieses Quartal, dieses Jahr, letztes Jahr oder ein eigener Datumsbereich; der Zeitraum geht beim Klick in den Ledger mit)
- **TBC-Triage** — alle `:tbc:`-Buchungen mit einer Ein-Klick-Aktion: *Konto zuweisen, Categorizer-Regel speichern, Tag entfernen*
- **Kategorisierungsregeln** — alle Regeln nach Konto gruppiert mit ihrer Trefferzahl im Journal, Konflikte und unvollständige Regeln oben; eine Regel bearbeiten, zwei Regeln zusammenführen (das Muster der zusammengeführten wird ein Alias; sie wird je nach Einstellung als veraltet markiert, gelöscht oder archiviert), ein Konto in allen Regeln umbenennen und veraltete Regeln archivieren oder löschen. Jede Änderung fragt vorher, danach bietet der Tab den Neuaufbau des Journals an. Archivieren (auch als Stellung für eine zusammengeführte Regel) verschiebt Notizen, und Obsidian zieht dabei je nach Verweis-Einstellung die Links in anderen Notizen nach. Diese anderen Notizen gehören nicht zum gesicherten Stand: Nach dem Zurückholen zeigen ihre Links wieder auf dieselben Regeln, stehen beim Verweisformat *Kürzester Pfad, wenn möglich* aber in der Kurzform statt in deiner ursprünglichen Schreibweise.
- **Finance-Dashboard** — Fünf-Karten-Übersicht (Saldi, TBC-Rückstand, Wiederkehrendes, größte Ausgabenkategorien, Vertrags-Auflauf)

### Aktionen

- **Journal aus CSVs neu aufbauen (eingebaut)** — Befehl, der `journal.ledger` und `accounts.ledger` direkt im Plugin erzeugt: kein Python, kein `uv`, kein Subprozess. Läuft auch mobil. Die Konten-Konfiguration kommt aus einer `konten.yaml` im Vault (Einstellung „Konten-Datei").
- **CSV-Import-Modal** — mehrere CSVs hinzufügen, je Datei eine Anti-Duplikat-Vorschau ansehen, dann importieren. Alles im Plugin: kein Python, kein Subprozess und keine temporäre Datei außerhalb des Vaults — läuft deshalb auch mobil.
- **Re-Import** — fährt den eingebauten Import erneut, mit UI-Sperre und Counter-Reset
- **Schnappschuss vor dem Regel-Schreiben** — vor jeder Änderung sichert das Plugin die betroffenen Regel-Notizen in seinem Ordner in der Vault-Konfiguration, aufbewahrt nach Großvater-Vater-Sohn (die 6 neuesten von heute, dazu je der älteste der letzten 7 Tage, 4 Wochen und 6 Monate; der jüngste Lauf bleibt immer; Läufe, die Regel-Notizen gelöscht haben, bleiben zusätzlich, die neuesten 50). **Zurückholen…** unter *Frühere Stände* im Tab „Regeln“ stellt den Stand vor einer Änderung wieder her.
- **Categorizer-Rule-Modal** — neue Pattern-Regel definieren, mit Live-Trefferzähler und Konflikt-Prüfung; schreibt nach `categorizer-rules/`
- **Konto-Vorschläge** — Type-Ahead aus `accounts.ledger` plus Frontmatter-Crawl, dedupliziert
- **Deep-Link-URI** — `obsidian://finance?mode=filter&kategorie=…` (auch `empfaenger=`, `account=`) zur Filter-Steuerung von außen

### So sieht das aus

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/dashboard.png" width="640" alt="Dashboard-Reiter mit Karten für Kontostände, letzte Aktivität, Schnellnavigation, Schnellaktionen und den größten Ausgabenkategorien des laufenden Monats.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/balances.png" width="640" alt="Balances-Reiter: je Konto Anfangssaldo mit Stichtag, Bewegung seit dem Stichtag und aktueller Stand.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/categories.png" width="640" alt="Categories-Reiter: Ausgabenkategorien als Hierarchie mit Betrag und Anteil in Prozent.">

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/triage.png" width="640" alt="To-classify-Reiter: vier noch nicht zugeordnete Buchungen mit Betrag und je einem Classify-Knopf, darunter die Summenzeile.">

## Wie es funktioniert

Das Plugin **rechnet nicht selbst aus Rohdaten** — es liest das hledger-Journal, das der Importer geschrieben hat, und macht daraus Ansichten. Die eine Stelle, an der es doch rechnet, ist der Kontostand:

### Stand-Am-aware Saldo-Logik

Das Plugin parst `opening_balances.ledger` mit einem kleinen eigenen Parser (`src/vendor/kit-app/finance-ledger/core/aggregator/openingBalances.ts`):

```typescript
parseOpeningBalances(text: string): Map<account, {amount, standAm}>
```

`computeSaldo(account)` = `opening.amount + Summe(tx mit tx.date > opening.standAm)`.

Bootstrap-Ablauf: Du trägst den aktuellen Bank-Saldo und das heutige Datum ins Frontmatter der Konto-Notiz ein (`anfangssaldo_eur` + `anfangssaldo_stand_am`). Der Importer schreibt daraus `opening_balances.ledger`. Das Plugin filtert dann die Buchungen vor dem Stand-Am.

## Voraussetzungen

- **Obsidian 1.15.1 oder neuer**, Desktop und Mobile (`isDesktopOnly: false`).
- Ein **hledger-Journal im Vault** — `journal.ledger`, `accounts.ledger` und optional `opening_balances.ledger`. Ohne Journal zeigen die Ansichten nichts an.
- Für den **eingebauten** Journal-Aufbau aus CSVs: eine `konten.yaml` im Vault. Kein Python, kein `uv` — dieser Weg läuft auch mobil.
- Optional `vertraege.yaml` (Vertrags-Notizen) und `sparziele.yaml` (Sparziele) neben der `konten.yaml`. Der Python-Importer wird nicht gebraucht.

### Kontonamen

Die Ansichten lesen den **Typ** eines Kontos (Vermögen, Schuld, Einnahme, Ausgabe, Eigenkapital) aus dem Kontenplan, nicht aus seinem Namen. Eine `account`-Zeile in der `accounts.ledger` trägt ihn als hledger-Tag (`account Rücklagen  ; type: A`, Werte `A` `L` `E` `R` `X` oder `Asset` `Liability` `Equity` `Revenue` `Expense`) und gilt für alle Unterkonten. Ohne Tag entscheidet die Wurzel des Namens: `Aktiva`, `Passiva`, `Einnahmen`, `Ausgaben`, `Eigenkapital` auf Deutsch und `Assets`, `Liabilities`, `Income` (oder `Revenues`), `Expenses`, `Equity` auf Englisch. Ein Kontenplan in einer der beiden Sprachen läuft so, wie er ist.

Der eingebaute Import legt einige Konten selbst an (Auffangkonto, Bankgebühren, Zinsen, Eröffnungsbilanz, das Durchlaufkonto für Umbuchungen zwischen deinen Konten). Er legt sie unter den deutschen Wurzeln an, solange die `konten.yaml` nichts anderes sagt:

```yaml
kontowurzeln:
  asset: Assets
  liability: Liabilities
  income: Income
  expense: Expenses
  equity: Equity
  clearing: Clearing
```

Nenne nur die Wurzeln, die du ändern willst. Für Wurzeln, die vom deutschen Standard abweichen, schreibt der Import die passenden `type:`-Tags in die `accounts.ledger`. 

Die Berichte ordnen die Ausgaben in 17 Kategorien nach dem Ordner direkt unter der Ausgaben-Wurzel (`Ausgaben:Lebensmittel:...`). Die Ordnernamen sind standardmäßig deutsch (`Wohnen`, `Lebensmittel`, …); der Schlüssel jeder Kategorie (`wohnen`, `lebensmittel`, …) steht fest, weil er das Frontmatter-Feld der Berichte und Budgets ist. Ein Block `kategorien:` in der `konten.yaml` benennt die Ordner um, damit ein Kontenplan mit `Expenses:Groceries` unter *Lebensmittel* landet statt unter *Sonstiges*:

```yaml
kategorien:
  lebensmittel: Groceries
  wohnen: Housing
  bankgebuehren: Bank_Fees
  sonstiges: Misc
  unkategorisiert: Uncategorized
```

Nenne nur die Kategorien, die du ändern willst; die Schlüssel sind `wohnen`, `tech_abos`, `versicherung`, `lebensmittel`, `essen_auswaerts`, `kommunikation`, `mobilitaet`, `steuern`, `gesundheit`, `freizeit`, `sonstiges`, `online_shopping`, `spende`, `mitgliedschaft`, `privat_transfers`, `bankgebuehren`, `unkategorisiert`. Ein Ordnername ist ein einzelnes Segment und gehört genau einer Kategorie; ein unbekannter Schlüssel oder ein doppelter Name wird beim Lesen der `konten.yaml` gemeldet. Die eigenen Konten des Imports (Bankgebühren, Auffangkonto) legt er unter den gewählten Ordnernamen an.

## Installation

**Empfohlen — über den Community-Store:** Obsidian → Einstellungen → Community-Plugins → Durchsuchen → **Finance Ledger** suchen → Installieren → Aktivieren. Aktualisierungen kommen wie bei jedem anderen Plugin über Obsidian.

**Alternativ — über den [AnySource Sideloader](https://git.jkaindl.de/jkaindl/anysource-sideloader)**, der Plugins von jeder git-Forge installiert und aktualisiert. Einmalig diesen Katalog abonnieren:

```
https://git.jkaindl.de/jkaindl/obsidian-catalog/raw/branch/main/catalog.json
```

Finance Ledger taucht danach in der Plugin-Liste des Sideloaders auf und aktualisiert sich wie jedes andere Plugin — ohne Kopiererei, und jeder Download wird per Prüfsumme verifiziert.

**Von Hand**, wenn keiner der beiden Wege passt:

1. `main.js`, `manifest.json` und `styles.css` aus dem [neuesten Release](https://github.com/johannes-kaindl/finance-ledger/releases) herunterladen.
2. Nach `<vault>/.obsidian/plugins/finance-ledger/` kopieren.
3. Obsidian → Einstellungen → Community-Plugins → **Finance Ledger** aktivieren.

Updates müssen dann von Hand wiederholt werden — genau dafür gibt es den Store und den Sideloader.

Aus dem Quelltext: `npm install && npm run build` erzeugt dieselben Dateien; `npm run deploy` legt sie direkt in ein konfiguriertes Vault (siehe *Bauen und ausliefern*).

## Verwendung

Das Pie-Chart-Symbol in der Seitenleiste öffnet das Dashboard. Alles Weitere über die Befehlspalette:

| Befehl | Ansicht |
|---|---|
| `Open finance dashboard` | Fünf-Karten-Übersicht: Saldi, TBC-Rückstand, Wiederkehrendes, Top-Ausgaben, Vertrags-Auflauf |
| `Open ledger viewer` | die filterbare Buchungstabelle |
| `Open balance overview` | Kontostände je Konto, Stand-Am-korrigiert |
| `Open category overview` | hierarchisches Kategorie-Aggregat |
| `Open TBC triage` | die offenen `:tbc:`-Buchungen samt Ein-Klick-Zuordnung |
| `Open categorizer rules` | der Tab „Regeln“ |
| `Rename account in rules` | fragt altes und neues Konto ab und benennt es in allen Regeln um |
| `Archive deprecated rules` / `Delete deprecated rules` | verschiebt oder löscht alle als veraltet markierten Regeln, nach Rückfrage |
| `Restore rules before the last change` | holt den jüngsten gesicherten Stand zurück, nach Rückfrage |
| `Rebuild journal from CSVs (built-in)` | baut `journal.ledger` und `accounts.ledger` neu — ohne externen Prozess |
| `CSV importieren` | Mehrfach-Upload mit Dedup; ersetzt er eine gleichnamige Datei, bleibt die alte Fassung gesichert |
| `Frühere Fassung einer Umsatz-CSV zurückholen` | holt die frühere Fassung einer beim Import ersetzten Umsatzdatei zurück; danach das Journal neu aufbauen |

Der übliche Ablauf: Journal aufbauen oder importieren → **TBC-Triage** abarbeiten (jede Zuordnung schreibt zugleich eine Categorizer-Regel, damit dieselbe Buchung künftig von selbst landet) → Dashboard lesen.

Von außen lässt sich das Ledger mit Filter öffnen: `obsidian://finance?mode=filter&kategorie=…&empfaenger=…&account=…` (jeder Parameter optional).

## Befehlszeile (CLI)

Das Plugin meldet Befehle am Obsidian-CLI an (in Obsidians allgemeinen Einstellungen einzuschalten). Sie brauchen Obsidian ab 1.12.2, laufen als `obsidian <befehl>` gegen die laufende Desktop-App und antworten auf Englisch. In einem Vault, der nicht der Standard-Vault ist, erreicht sie nur `vault=<name>` an erster Stelle; ohne antwortet das CLI `Error: Command … not found`. Der Exit-Code des CLI ist auch bei Fehlern 0 und stderr leer; `obsidian-shell run` macht daraus Exit 20. Für Skripte `format=json` anhängen und `ok` lesen.

| Befehl | Parameter | Wirkung |
|---|---|---|
| `finance-ledger:status` | | Befehle, Finanzordner gesetzt (ja/nein), letzter Re-Import, seither angelegte Regeln, Anzeige-Einstellungen |
| `finance-ledger:tbc` | `limit=` (20) | liest: noch zu klassifizierende Empfänger mit Anzahl und Summe |
| `finance-ledger:balances` | `limit=` (20) | liest: Kontostände der Aktivkonten |
| `finance-ledger:categories` | `from=`, `to=` (`JJJJ-MM-TT`), `kind=` (`expense`, `income`, `all`), `limit=` (20) | liest: Summen je Kategorie |
| `finance-ledger:rule-check` | `pattern=` (Pflicht), `type=` (`substring`, `paypal-sub`) | liest: Treffer eines Musters und ob die App eine Regel dafür speichern würde |
| `finance-ledger:postings` | `account=` (samt Unterkonten), `counterparty=` (Namensteil), `from=`, `to=`, `limit=` (20) | liest: die Buchungen, neueste zuerst |
| `finance-ledger:accounts` | `limit=` (20) | liest: Konten mit Buchungen, ihr Typ und die Zahl der Buchungen |
| `finance-ledger:rule-create` | `pattern=` und `account=` (Pflicht), `type=`, `tags=` (mit Komma), `dry-run` | **schreibt** eine Regel-Notiz, mit gesichertem Stand zum Zurückholen; abgelehnt, wo der Dialog nicht speichern würde |
| `finance-ledger:csv-check` | `csv=` (Vault-Pfad im Finanzordner) und `account=` (ID aus der Kontendatei), beide Pflicht | liest: wie viele Buchungen einer Bank-CSV gegenüber den schon importierten CSV-Dateien neu sind |
| `finance-ledger:rebuild` | `overwrite` (Pflicht zum Schreiben), `dry-run` | **schreibt:** baut Journal und erzeugte Notizen aus den CSV-Dateien neu, wie der Befehl in der App, und überschreibt sie |
| `finance-ledger:filter-preset-save` | `name=` (Pflicht), `from=`, `to=`, `counterparty=`, `account=`, `tags=`, `replace=yes`, `dry-run` | **schreibt** ein Filter-Preset auf diesem Gerät; ein gleichnamiges mit anderen Werten wird nur mit `replace=yes` ersetzt |
| `finance-ledger:filter-preset-delete` | `name=` (Pflicht), `delete` (Pflicht zum Schreiben), `dry-run` | **löscht** ein Filter-Preset auf diesem Gerät |

`rule-create`, `rebuild`, `filter-preset-save` und `filter-preset-delete` schreiben, alle anderen Befehle lesen nur; eine CSV-Datei importieren bleibt in der App. `limit=` geht bis 1000. Beträge tragen das Vorzeichen aus `journal.ledger` (Ausgaben positiv, Einnahmen negativ), die Vorzeichen- und Farbeinstellung gilt dort nicht. Die Antworten enthalten Finanzdaten aus dem Finanzordner.

```text
$ obsidian vault=<vault> finance-ledger:tbc
Journal Money/Ledger/journal.ledger: 2 counterparties without a rule, 3 transactions, 90.10 EUR.
Bike Shop: 1 transaction, 80.00 EUR
Corner Bakery: 2 transactions, 10.10 EUR
```

## Konfiguration

Einstellungen → Community-Plugins → **Finance Ledger**:

<img src="https://raw.githubusercontent.com/johannes-kaindl/finance-ledger/main/docs/images/settings.png" width="820" alt="Die Plugin-Einstellungen: eine Hilfe-Zeile, darunter der Abschnitt „Amount display" mit Live-Vorschau (Einnahmen grün, Ausgaben rot), das Auswahlfeld für die Vorzeichen-Konvention und drei Farbschema-Kacheln (Classic ausgewählt, Monochrome, Inverted).">

- **Betragsdarstellung**: Vorzeichen-Modus (*intuitiv*: Einnahmen +, Ausgaben − · *buchhalterisch*: roh nach hledger) plus Farbschema (klassisch / monochrom / invertiert) als Swatch-Kacheln mit Live-Vorschau. Der Fluss folgt der Einstellung, Saldi bleiben vorzeichen-basiert; die Farbe hängt am Konto-Typ und ist orthogonal zum Vorzeichen.
- Vault-relative Pfade zu Ledger, Konten, Verträgen und Categorizer-Rules
- **Regel-Verwaltung**: was mit einer zusammengeführten Regel geschieht (als veraltet markieren, löschen, archivieren) und der Archivordner (leer: `_Archive` im Regel-Ordner)
- `uv`-Binary-Pfad mit Auto-Detect-Fallback
- Filter-Presets (anlegen, ändern, löschen — lokal gespeichert)

## Dokumentation

Die vollständige Dokumentation (englisch) liegt in [`docs/`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/README.md):

- **[Getting started](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/getting-started.md)** — von der Installation bis zur ersten Saldo-Übersicht.
- **[Troubleshooting](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/troubleshooting.md)** — die genaue Meldung, ihre Ursache und die Abhilfe.
- **[Design-System](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design.md)** — Tokens und wo sie verdrahtet sind.

## Design-System

Das Plugin nutzt drei Schichten:

- **Obsidian-CSS-Variablen** für Layout, Typografie, Rahmen und Flächen (theme-agnostisch)
- **`--fl-*`-Tokens** für finanz-spezifische Semantik (Credit-/Debit-/TBC-Farben, Konto-Typ-Akzente, Geld-Darstellung, Karten-Oberkanten)
- die **KSP-Signal-Palette** als Fundament der `--fl-*`-Tokens, mit Light-Mode-Korrekturen für AA-Kontrast

Verdrahtet in fünf Ansichten — Saldo-Übersicht, Finance-Dashboard, Ledger-View, TBC-Triage und Kategorie-Übersicht. Geldwerte tragen `.fl-money` plus Vorzeichenfarbe, Konto-Chips eine `data-type`-Outline, Karten eine `data-card`-Oberkante, Status-Punkte `.fl-txn-state`. Die Light-Mode-Brücke dimmt die Signalfarben für AA-Kontrast.

Ausführliche Doku: [`docs/design.md`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design.md) (Überblick und Verdrahtungsstand) und [`docs/design/README.md`](https://github.com/johannes-kaindl/finance-ledger/blob/main/docs/design/README.md) (kanonische Token-Dateien).

## Mobile-Status

- **Keine Nur-Desktop-Pfade mehr (Stand 2026-10-03):** CSV-Import-Modal, Vorschau und Re-Import laufen im Plugin. Der Python-Subprozess und der Node-Dateisystemzugriff sind weg, und damit auch die Plattform-Sperren, die an ihnen hingen. ⚠️ Auf einem echten Telefon oder Tablet noch **nicht** nachgemessen — der Codeweg ist node-frei und durch Tests gedeckt, die Dateiauswahl auf Mobilgeräten ist ungeprüft.
- **Nichts ist mehr desktop-gebunden:** Journal, Konto-, Vertrags-, Sparziel-, Bericht-, Kategorie-, Empfänger-, Tx-Typ-, Mandats- und Regel-Notizen sowie der Import-Report schreibt das Plugin selbst.
- **Mobile Icons:** Auf iPhone und iPad sind nach dem letzten Icon-Fix teils noch Platzhalter sichtbar — die Diagnose steht am Desktop mit Mobile-DevTools aus.

## Der begleitende Importer

Der Python-CLI-Importer, der das Journal erzeugt, ist ein eigenes Projekt und **noch nicht veröffentlicht**. Seine Ausgabe im Vault liegt unter `<vault>/<financeRoot>/Ledger/` plus den Notiz-Ordnern `10-Konten`, `20-Verträge`, `30-Sparziele`, `40-Monatsberichte`, `45-Kategorien`, `55-Categorizer-Rules`, `60-Empfänger`, `70-Quartalsberichte`, `80-Jahresberichte` und `05-Bases`.

Alles, was das Plugin darüber hinaus braucht — den eingebauten Aufbau aus CSVs — macht es selbst.

### Notiz-Schema der Ausgabe (Marker-System)

Alle vom Importer geschriebenen Notizen (Konto, Bericht, Kategorie, Empfänger, Regel) nutzen ein Marker-Muster, das Nutzer-Änderungen schützt:

```
---
Frontmatter
---
<vom Nutzer editierbarer Kopf>

<!-- BEGIN: AUTO-GENERATED -->
Auto-Abschnitt (Tabellen, Mermaid-Charts, Bases-Embeds, Verweise)
<!-- END: AUTO-GENERATED -->

## 📌 Notizen
Nutzer-Zone — bleibt bei jedem erneuten Lauf unangetastet.
```

Dazu: Mermaid-Charts (Pie für Top-Kategorien, Bar und xy-Line für Trends) und zusammenklappbare Bases-Embeds in `[!quote]`-Callouts.

### Budget-Schicht

Monatsberichte tragen einen Budget-Abschnitt: Soll (12-Monats-Mittel) / Ist / Prognose (lineare Hochrechnung) / Differenz / Ampel (🟢 unter 90 % vom Soll, 🟡 90–110 %, 🔴 über 110 %). Ein Vorbehalt erscheint, wenn das Mittel auf weniger als 12 Monaten beruht.

## Bauen und ausliefern

```bash
npm install                # einmalig
npm test                   # vitest run (Verdrahtung und Bundle-Wächter)
npm run build              # esbuild → main.js (Repo-Root)
npm run dev                # esbuild --watch (Sourcemap inline, kein Minify)
npm run deploy             # build + manifest.json, main.js, styles.css ins Vault kopieren
```

`npm run deploy` kopiert in das per Umgebungsvariable gesetzte Ziel:

```bash
export OBSIDIAN_PLUGIN_DIR="<vault>/.obsidian/plugins/finance-ledger"
npm run deploy
```

Danach in Obsidian: Einstellungen → Community-Plugins → Safe Mode aus → **Finance Ledger** aktivieren. Bei Updates erneut `npm run deploy` und das Plugin neu laden (aus- und einschalten oder `Cmd+R`).

## Repo-Layout

| Pfad | Zweck |
|------|-------|
| `src/main.ts` | Plugin-Hülle: ruft `mountFinanceLedger` |
| `src/vendor/` | vendorte Quellen aus `obsidian-kit` und `code-kit`; der ganze Plugin-Code ist die App `src/vendor/kit-app/finance-ledger/`, gepflegt in obsidian-kit `src/apps/finance-ledger/` |
| `src/vendor/kit-app/finance-ledger/core/aggregator/openingBalances.ts` | Stand-Am-aware Parser für `opening_balances.ledger` |
| `src/vendor/kit-app/finance-ledger/core/aggregator/saldo.ts` | Stand-Am-aware `computeSaldo` |
| `tests/` | Verdrahtungstest und Bundle-Wächter; die Fachtests laufen in obsidian-kit (`tests/apps/finance-ledger/`) |
| `docs/design/` | kanonische Quelle des Design-Systems |
| `docs/design.md` | Überblick über das Design-System |
| `styles.css` | erzeugt aus den vendorten CSS-Konstanten (`npm run styles`) |
| `manifest.json` | Obsidian-Plugin-Manifest (id: `finance-ledger`) |
| `main.js` | esbuild-Ausgabe (nicht getrackt, hängt am Release) |
| `package.json` | npm-Scripts |
| `esbuild.config.mjs` | Bundle-Konfiguration |
| `vitest.config.ts` | Test-Konfiguration |
| `tsconfig.json` | TypeScript-Konfiguration |
| `AGENTS.md` | Architektur-Konventionen für Coding-Agenten |
| `CHANGELOG.md` | Release-Notes |

## Lizenz

- **Code:** AGPL-3.0-or-later ([`LICENSE`](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE))
- **Dokumentation und Text:** CC BY-SA 4.0 ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/finance-ledger/blob/main/LICENSE-DOCS))

Copyright © 2026 Johannes Kaindl.
