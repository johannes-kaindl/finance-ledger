# Aufnahme-Vertrag — README-Bilder

Was jedes Bild zeigen **muss**, damit eine Neuaufnahme dieselbe Aussage trifft. Der Bild-Standard (Klassen, Breiten, Budgets) liegt zentral in `_docs/readme/readme-spec.json`; geprüft wird mit `npm run shots:check`.

Aufnahme: `npm run shots -- --setup`, **Zweitinstanz** mit eigenem Profil starten (nicht die laufende App quitten — s. „Was der Lauf voraussetzt“), dann `npm run shots -- --port <port>`.

## Bilder

| Datei | Klasse | referenziert von | muss zeigen |
|---|---|---|---|
| `hero-clip.webp` | hero-video | `README.md`, `README.de.md`, ganz oben, mit Unterschrift darunter | Der README-Clip aus clipwerk (`plugins/finance-ledger`, gebaut mit `bin/plugin-stueck finance-ledger`) aus der Sequenz `zuordnen/` (§ Store listing; Aufnahme-Commit `c6d0d8b`, Finance Ledger 0.18.5, Obsidian 1.16.2): **Classify** bei Bike Shop, Konto `Expenses:Bike` tippen, **Save rule**, die Zeile ist weg, zwei offene Zahlungen bleiben. Jede Handlung wird vorher angesagt, der Rest des Fensters ist gedimmt. 11,5 s, 1280 px breit, animiertes WebP. Nicht von `npm run shots` aufgenommen, sondern von Hand kopiert. |
| `dashboard.png` | feature | `README.md`, `README.de.md` | Reiter **Dashboard** mit den Karten (Salden, offene Zuordnungen, wiederkehrende Zahlungen, größte Ausgabenkategorien). Mindestens drei Karten mit echten Zahlen aus dem Fixture |
| `balances.png` | feature | `README.md`, `README.de.md` | Reiter **Balances**: die drei Konten mit Anfangssaldo, Bewegung und Endstand. Zeigt die Stand-Am-Logik — deshalb muss das Anfangssaldo-Datum sichtbar sein |
| `categories.png` | feature | `README.md`, `README.de.md` | Reiter **Categories**: die Kategorie-Hierarchie mit Beträgen und Anteil in Prozent, mindestens eine aufgeklappte Ebene |
| `triage.png` | feature | `README.md`, `README.de.md` | Reiter **Triage** mit den vier `:tbc:`-Buchungen des Fixtures, der Aktion, die daraus eine Regel macht, und der Summenzeile darunter (das Fenster bleibt bis zur Aufnahme klein, sonst rutscht die Summenzeile aus der Box). Das ist der Arbeitsablauf, den das Plugin eigentlich verkauft |
| `settings.png` | feature | `README.md`, `README.de.md` | Die Unterseite **Appearance** des Einstellungen-Tabs mit **Amount display**: die Live-Vorschau (Einnahme grün, Ausgabe rot), das Auswahlfeld für die Vorzeichen-Konvention und die drei Farbschema-Kacheln mit der aktiven sichtbar markiert. Das ist der visuell aussagekräftigste Teil der Einstellungen. **Klasse `feature`, nicht `detail`** — gemessen ist das Bild breiter als hoch (Verhältnis 1,31) |

## Was die Bilder NICHT zeigen dürfen

- **Keine echten Daten.** Alles kommt aus `fixture/` — erfundene Firmen (*Acme Power*, *Northwind Grocers*, *Globex*), erfundene IBANs, *Jane Doe* als Inhaberin.
- **Kein zweites Plugin.** Die Fixture-Vault-Konfiguration aktiviert nur `finance-ledger`; sonst malen fremde Ribbon-Icons in jedes Bild.
- **Keine deutsche Oberfläche.** Die Plugin-UI folgt Obsidians Spracheinstellung; für die Aufnahme steht sie auf Englisch, weil `README.md` die kanonische Fassung ist.

## Kontonamen im Fixture

Das Fixture trägt **englische Wurzeln** (`Assets:`, `Liabilities:`, `Income:`, `Expenses:`, `Equity:`), damit die englischen Bilder keine deutschen Kontonamen zeigen. Der Kontotyp kommt aus dem Kontenplan: `make-ledger.mjs` schreibt wie der Importer die `type:`-Tags in die `accounts.ledger`, und `konten.yaml` setzt `kontowurzeln`, damit der Import des GUI-Smokes dieselben Wurzeln anlegt.

Bis 2026-11-18 standen hier deutsche Wurzeln (`Ausgaben:Groceries:Northwind`), weil das Plugin den Typ am Namen erkannte; das war ein offener Befund und ist erledigt. Wer die Wurzeln im Fixture wieder ändert, ändert `kontowurzeln` in `konten.yaml`, die Tags im Generator und die Wurzeln in `scripts/gui-smoke.ts` (`FIXTURE_WURZELN`) zusammen.

## Fixture

`fixture/notes/` — drei Konten, 40 Buchungen über drei Monate, davon vier ohne Zuordnung (`:tbc:`, für die Triage-Ansicht) und mehrere mit `:recurring:`. Dazu drei Categorizer-Regeln, `konten.yaml`, `journal.ledger`, `accounts.ledger` und `opening_balances.ledger`.

`fixture/obsidian/` — Vault-Konfiguration: nur dieses Plugin aktiv, keine Inline-Titel, Eigenschaften-Tabelle ausgeblendet (`propertiesInDocument: hidden`, seit Obsidian 1.13 der richtige Schlüssel).

## Was der Lauf voraussetzt

- **Eine Zweitinstanz mit eigenem Profil**, nicht die reguläre App. Dieses Rezept braucht einen frischen Start je Bild; auf der regulären Instanz wäre das ein Quit, der die Sitzung einer fremden Session zerstört, während der eigene Lauf sauber grün bleibt. Die Sperre hängt am **Profil**, nicht am Rechner (gemessen 2026-09-02): eigenes `--user-data-dir`, eigener Debug-Port. Das Rezept in `scripts/shots.ts` nennt die vier Schritte im Kopf.
- **Den CDP-Lock nehmen** (`~/.claude/hooks/obsidian-cdp-lock.py acquire --exclusive focus`). Er sieht den Port nicht, sondern den Kommandotext — ohne Halter blockt er genauso wie bei fremdem Halter, die Zweitinstanz entbindet also nicht davon.
- Den Aufnahme-Vault (`npm run shots -- --setup` legt ihn an) **in der Zweitinstanz öffnen** und ihm vertrauen. ⚠️ **Nicht über einen `obsidian://`-Link** — der geht an die *reguläre* Instanz, die den Protokoll-Handler hält. Ein frisches Profil erfährt seinen Vault über die **eigene `obsidian.json`** (`{"vaults":{"<id>":{"path":"…","ts":…,"open":true}}}`), und die liest Obsidian **nur beim Start**: erst schreiben, dann starten. Das Rezept in `scripts/shots.ts` zeigt den Dreizeiler.
- **Den eigenen Build im Aufnahme-Vault** (`npm run deploy` mit `OBSIDIAN_PLUGIN_DIR` auf dessen Plugin-Ordner). `npm run shots` baut und deployt nicht selbst: es fotografiert, was installiert ist, nicht was im Arbeitsbaum liegt — und meldet dabei Erfolg.
- Die Aufnahmesprache ist **app-weit** (`localStorage["language"]`): der Treiber stellt sie auf Englisch und **danach auf den Vorwert zurück** — sonst startet der Arbeits-Vault des Maintainers in der Aufnahmesprache.

## Store listing

The pictures for the Obsidian store and the clip are composed in clipwerk (`plugins/finance-ledger`) from recordings made by `scripts/listing.ts` (`npm run listing`). The output (`out/listing/`) is not tracked; next to each picture lies a JSON file with size, font size of the main spot, commit, versions and date. The README images above stay with `npm run shots`.

State: default theme in dark, no ribbon, no status bar, no sidebars, the finance hub as the only tab. Phone pictures use Obsidian's mobile emulation, 440 × 956; the emulation is not the device.

Data is invented (`fixture/listing/`): one checking account with an opening balance of 1,200.00 as of 2026-09-30, thirteen payments in October 2026, five rules. No bank, account number, person or brand is real. The journal is built by the plugin itself (**Rebuild journal**) from `october.csv`. Sums the pictures rest on: expenses 1,248.35 (Home 912.00, Food 216.45, without a rule 119.90), balance 2,351.65; after a rule for Bike Shop: Bike 89.00, without a rule 30.90.

No recording may show one of the collective accounts the import writes into `accounts.ledger` under German names (cash, bank fees, clearing and the like). The rule dialog must carry the hint *Type-ahead from the declared accounts* and name no number of accounts.

| Recording | Must show | The run fails unless |
|---|---|---|
| `kategorien` | Expense categories with Home and Food expanded, amounts and shares. | the four sums are there |
| `ledger-ausgaben`, `ledger-food` | The ledger filtered to `Expenses` and to `Food`, with the sum of the visible rows. | 12 rows with 1,248.35 and 7 rows with 216.45 |
| `salden` | The account with balance and as-of date. | balance 2,351.65 |
| `offen` | The three payments without a rule. | the three amounts and their total 119.90 |
| `<name>-mobil` | The same on the phone. | the same sums, at least one row in view |
| `vorher`, `nachher` | The categories before and after a rule for Bike Shop. | before: no Bike account and 119.90 without a rule; after: the rule is saved through the dialog, the journal rebuilt, Bike 89.00 and 30.90 without a rule |
| `regel` | The dialog for a new rule for Bike Shop with `Expenses:Bike`. | both values are in the fields, it matches 1 transaction and **Save rule** is there |
| `zuordnen/` | **Classify** at Bike Shop, type the account, **Save rule**, the row is gone and two remain. | the same, the counter says 1 new rule, and the rule is in a note afterwards |

Without `--only` everything runs: first the recordings that write a rule (`zuordnen`, `regel`, `vorher`, `nachher`), then the reading ones on the desktop, the phone last.

```bash
npm run build && npm run shots -- --setup --port <port>
npm run listing -- --port <port>                                   # everything
npm run listing -- --port <port> --only zuordnen,regel             # a selection
npm run listing -- --list
```
