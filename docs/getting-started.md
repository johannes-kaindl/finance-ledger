---
plugin: finance-ledger
bereich: tutorial
summary: "This walks you from an empty vault to your first balance overview."
---

# Getting started

This walks you from an empty vault to your first balance overview. You need Obsidian 1.16.2 or newer, the plugin installed (see the [README](https://github.com/johannes-kaindl/finance-ledger/blob/main/README.md#install)) and one or more bank CSV exports. The built-in import reads two formats, both from the German Sparkasse: the export **Excel (CSV-CAMT V8)** and the transaction CSV of its Visa card.

## 1. Enable the plugin and choose the finance folder

Enable **Finance Ledger** under **Settings → Community plugins**. Then open **Settings → Finance Ledger** and set **Finance project folder** to a vault-relative folder, for example `Finance`. Until you do, every view says *Configure your finance project folder in the Finance Ledger settings.*

New notes link back to the project note through a property named `projektbezug`. If your vault uses another name for that property (for example `projekt`), set **Property for the project link** in the same settings group; notes that already exist keep the property they have.

## 2. Describe your accounts

Create `konten.yaml` in the finance folder (the file name is the **Accounts file** setting). One entry per bank account:

```yaml
konten:
  - id: checking
    iban: DEMO0000000001
    ledger_account: "Assets:Bank:Everyday Checking"
    bank: Example Bank
    konto_typ: giro
    konto_rolle: checking
    csv_schema: sparkasse_camt52
    inhaber: Jane Doe
    filename: "Account 01 – Everyday Checking.md"
```

`csv_schema` is `sparkasse_camt52` for the CAMT export and `sparkasse_visa` for a Visa CSV. In `iban` put the account number of the first column of the CSV; spaces in it do not matter. The import matches transactions to the account by this number.

The import creates a few accounts of its own (catch-all, bank fees, opening balance) under German root names such as `Ausgaben:` unless you add a `kontowurzeln:` block to this file; the README section *Account names* shows it. Accounts you name yourself, like the one above, keep your names.

## 3. Drop the CSVs in

Copy the exports into the **Statements subfolder** of the finance folder (`Umsätze` by default).

## 4. Rebuild the journal

Open the command palette and run **Rebuild journal from CSVs (built-in)**. You see *Rebuilding journal…*, then a summary such as *18 transactions from 3 CSV(s) — 0 duplicate(s) skipped, 12 to classify*, followed by *3 account/contract note(s) updated*. The plugin has now written `journal.ledger`, `accounts.ledger` and `opening_balances.ledger` under `Ledger/` and created or updated one note per account. No Python is involved.

## 5. Set the opening balance

Open an account note and set two frontmatter fields to the balance your bank shows today and today's date:

```yaml
anfangssaldo_eur: 1234,56
anfangssaldo_stand_am: 2026-09-26
```

Run **Rebuild journal from CSVs (built-in)** again. Transactions up to and including that date are no longer counted twice. Until you do this, the balance overview warns that it shows *only transaction movement, NOT the real bank balance*.

## 6. Look at the result

Click the pie-chart ribbon icon **Open finance hub**. The tabs are **Dashboard**, **Ledger**, **Categories**, **Balances** and **To classify**. **Balances** shows per account the opening balance with its as-of date, the movement since then and the current balance.

## 7. Classify what is left

Open **To classify**. Each row is a transaction without a category. Press **Classify**, pick a ledger account and press **Save rule** — the same counterparty is then sorted by itself on the next rebuild.

## Where to go next

The [README](https://github.com/johannes-kaindl/finance-ledger/blob/main/README.md) lists every setting and command. If a step failed, see [Troubleshooting](troubleshooting.md).
