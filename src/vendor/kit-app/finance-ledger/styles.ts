// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eigene Stilregeln der App finance-ledger. Reines Literal: das Plugin erzeugt daraus (plus die Kit-Konstanten HUB_CSS, PROMPT_TEXT_CSS, SETTING_BODY_HOST_CSS, SHOW_TEXT_CSS) seine styles.css.
export const FINANCE_LEDGER_CSS = `/* ============================================================================
   Store-CSS-Lint: welche Eigenschaften hier bewusst NICHT vorkommen
   ============================================================================
   Der Review des Community Stores prüft die Stylesheet-Eigenschaften gegen eine
   Feature-Liste (web-features/Baseline) und bewertet ein Feature als Ganzes: er
   meldet JEDE Verwendung, sobald ein einzelnes Teilfeature als unvollständig
   geführt wird — auch wenn genau dieses Teilfeature im Stylesheet nicht
   vorkommt.

   Zweimal gemessen am 2026-10-03, an zwei Reviews hintereinander:

   1. Die Schrift-Fallback-Kette trug die systemeigene Monospace-Kennung aus dem
      Feature „extended-system-fonts". Entfernt; die Monospace-Variable des
      Themes greift ohnehin zuerst.
   2. Textdekoration mit zwei Werten wurde gemeldet (2 Zeilen). Das Zerlegen in
      die beiden Langformen half NICHT, es verdoppelte die Meldung auf 4 Zeilen:
      beide Langformen gehören zum selben Feature, dessen unvollständiger Teil
      die Linienstärke ist — die hier nie gesetzt wurde. Seither läuft die
      gepunktete Unterstreichung über border-bottom (Feature „borders", kein
      unvollständiges Teilfeature) plus display: inline-block, damit die Linie
      am Text endet und nicht über die volle Kartenbreite läuft.

   Praktische Folge für künftige Arbeit: Bei einer Lint-Meldung über ein
   „partially supported" Feature nicht die Schreibweise variieren, sondern die
   Eigenschaft durch eine aus einem anderen Feature ersetzen. Die Teilfeatures
   eines Features lassen sich lokal nachsehen (web-features plus
   @mdn/browser-compat-data); die Zuordnung Zeile → Feature nimmt der Store
   vor, nicht wir.
   ============================================================================ */

/* ============================================================================
   Finance Plugin — styles.css
   ----------------------------------------------------------------------------
   Foundation : Kuro Signal Protocol (KSP)  signal palette + light-mode bridge
   Layer      : Finance-Ledger semantic tokens (TXN states, account types, …)
   Theme      : Obsidian CSS variables for surfaces, typography, borders
   ----------------------------------------------------------------------------
   Source-of-Truth for token values: docs/design/{ksp,finance}-tokens.css
   This file mirrors them with --fl-* prefix + Obsidian-var integration.
   ============================================================================ */

/* ============================================================================
   1. FINANCE-LEDGER SEMANTIC TOKENS  (UI-STANDARD §3 — theme-adaptive)
   The plugin's domain colour language, mapped onto Obsidian's own theme
   variables. No hardcoded palette: every hue tracks the active theme
   (light/dark, community themes) automatically. The former --fl-signal-*
   primitive palette + theme-light override block were removed here.
   ============================================================================ */

body {
  /* TXN states — primary money semantics track success/error/warning */
  --fl-txn-credit:     var(--text-success);
  --fl-txn-debit:      var(--text-error);
  --fl-txn-tbc:        var(--text-warning);
  --fl-txn-reconciled: var(--color-green);
  --fl-txn-transfer:   var(--color-cyan);
  --fl-txn-recurring:  var(--color-purple);
  --fl-txn-orphan:     var(--color-orange);
  --fl-txn-future:     var(--color-blue);

  /* Account-type accents (chips / pills) */
  --fl-acct-asset:     var(--color-green);
  --fl-acct-liability: var(--color-red);
  --fl-acct-income:    var(--color-cyan);
  --fl-acct-expense:   var(--color-orange);
  --fl-acct-equity:    var(--text-muted);

  /* Typed-card top borders */
  --fl-card-deadline-top: 2px solid var(--text-error);
  --fl-card-tbc-top:      2px solid var(--text-warning);
  --fl-card-balance-top:  2px solid var(--text-muted);
  --fl-card-trend-top:    2px solid var(--color-purple);
  --fl-card-orphan-top:   2px solid var(--color-orange);

  /* Tabular figures — required everywhere money is displayed */
  --fl-num-feat: "tnum" 1, "lnum" 1, "ss01" 1;
}

/* ============================================================================
   3. PLUGIN STRUCTURAL TOKENS
   Layout, spacing, motion. UI surfaces use Obsidian vars (cf. layer 6).
   ============================================================================ */

body {
  --fl-space-1:  4px;
  --fl-space-2:  8px;
  --fl-space-3: 12px;
  --fl-space-4: 16px;
  --fl-space-5: 24px;
  --fl-space-6: 32px;
  --fl-space-7: 48px;

  --fl-radius-sm:   3px;
  --fl-radius-md:   6px;
  --fl-radius-lg:  10px;
  --fl-radius-xl:  14px;
  --fl-radius-full: 999px;

  --fl-ease-signal: cubic-bezier(0.2, 0.8, 0.2, 1);
  --fl-ease-ghost:  cubic-bezier(0.4, 0, 0.2, 1);
  --fl-ease-pulse:  cubic-bezier(0.4, 0, 0.6, 1);

  --fl-dur-fast: 120ms;
  --fl-dur-base: 200ms;
  --fl-dur-slow: 360ms;
}

/* ============================================================================
   4. UTILITY CLASSES — finance-specific patterns
   Adopt these in view code (LedgerView, FinanceDashboardView, TBCTriageView).
   ============================================================================ */

/* --- Money display: monospaced, tabular, signed coloring --- */
.fl-money {
  font-family: var(--font-monospace, monospace);
  font-variant-numeric: tabular-nums lining-nums;
  font-feature-settings: var(--fl-num-feat);
  font-weight: 500;
  white-space: nowrap;
}
/* Semantische tone-Klassen (F1): der Helper entscheidet gut/schlecht/neutral,
   nicht mehr das Roh-Vorzeichen. Voll theme-delegiert. */
.fl-money.is-good  { color: var(--fl-txn-credit); }
.fl-money.is-bad   { color: var(--fl-txn-debit); }
.fl-money.is-muted { color: var(--text-muted); }
.fl-money.is-zero  { color: var(--text-faint); }
.fl-money .fl-sym  { color: var(--text-faint); margin-right: 2px; }

/* ── F1: Darstellungs-Settings (Swatch-Kacheln + Live-Vorschau) ───────────── */
.fl-display-preview {
  margin: 0.5em 0 0;
  padding: 0.5em 0.75em;
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
}
.fl-display-preview-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 2px 0;
}
.fl-swatch-tiles {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5em;
}
.fl-swatch-tile {
  flex: 1 1 8em;
  min-width: 8em;
  padding: 0.5em;
  border: 2px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  cursor: pointer;
  transition: border-color 0.1s ease;
}
.fl-swatch-tile:hover { border-color: var(--background-modifier-border-hover); }
.fl-swatch-tile.is-selected { border-color: var(--interactive-accent); }
.fl-swatch-chips {
  display: flex;
  gap: 4px;
  margin-bottom: 0.35em;
}
.fl-swatch-chip {
  width: 1.5em;
  height: 1.5em;
  border-radius: var(--radius-s);
}
.fl-swatch-chip.is-good  { background: var(--fl-txn-credit); }
.fl-swatch-chip.is-bad   { background: var(--fl-txn-debit); }
.fl-swatch-chip.is-muted { background: var(--text-muted); }
.fl-swatch-tile-name { font-weight: 600; }
.fl-swatch-tile-desc { font-size: var(--font-ui-smaller); color: var(--text-muted); }

/* --- Account-type chip --- */
.fl-acct-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--fl-space-1);
  padding: 2px var(--fl-space-2);
  border-radius: var(--fl-radius-full);
  font-size: 0.85em;
  font-weight: 500;
  border: 1px solid var(--background-modifier-border);
  background: var(--background-secondary);
  color: var(--text-normal);
}
.fl-acct-chip[data-type="asset"]     { border-color: var(--fl-acct-asset); }
.fl-acct-chip[data-type="liability"] { border-color: var(--fl-acct-liability); }
.fl-acct-chip[data-type="income"]    { border-color: var(--fl-acct-income); }
.fl-acct-chip[data-type="expense"]   { border-color: var(--fl-acct-expense); }
.fl-acct-chip[data-type="equity"]    { border-color: var(--fl-acct-equity); }

/* --- TXN state indicator dot --- */
.fl-txn-state {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
  vertical-align: middle;
}
.fl-txn-state[data-state="credit"]     { color: var(--fl-txn-credit); }
.fl-txn-state[data-state="debit"]      { color: var(--fl-txn-debit); }
.fl-txn-state[data-state="tbc"]        { color: var(--fl-txn-tbc); }
.fl-txn-state[data-state="reconciled"] { color: var(--fl-txn-reconciled); }
.fl-txn-state[data-state="transfer"]   { color: var(--fl-txn-transfer); }
.fl-txn-state[data-state="recurring"]  { color: var(--fl-txn-recurring); }
.fl-txn-state[data-state="orphan"]     { color: var(--fl-txn-orphan); }
.fl-txn-state[data-state="future"]     { color: var(--fl-txn-future); }

/* --- Typed-card surface --- */
.fl-card {
  background: var(--background-secondary);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--fl-radius-md);
  padding: var(--fl-space-4);
  color: var(--text-normal);
}
.fl-card[data-card="deadline"] { border-top: var(--fl-card-deadline-top); }
.fl-card[data-card="tbc"]      { border-top: var(--fl-card-tbc-top); }
.fl-card[data-card="balance"]  { border-top: var(--fl-card-balance-top); }
.fl-card[data-card="trend"]    { border-top: var(--fl-card-trend-top); }
.fl-card[data-card="orphan"]   { border-top: var(--fl-card-orphan-top); }

/* ============================================================================
   5. EXISTING PLUGIN CLASSES — minimal scaffolding using Obsidian vars + tokens
   These are already wired in src/views/* and src/ui/*. We give them sensible
   defaults that respect Obsidian theming. Visual polish is a follow-up burst.
   ============================================================================ */

/* --- Finance-Dashboard grid + cards --- */
.finance-dashboard-grid {
  display: grid;
  /* min(): in einer schmalen Seitenleiste ragte eine Karte sonst über den Rand, und die Beträge waren abgeschnitten. */
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
  gap: var(--fl-space-3);
}
.finance-dashboard-card {
  background: var(--background-secondary);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--fl-radius-md);
  padding: 10px;
  color: var(--text-normal);
  transition: border-color var(--fl-dur-fast) var(--fl-ease-signal);
}
.finance-dashboard-card:hover {
  border-color: var(--background-modifier-border-hover);
}
.finance-mobile-info {
  font-size: 0.85em;
  color: var(--text-muted);
  margin-top: var(--fl-space-2);
}

/* --- Ledger filter bar --- */
.ledger-filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fl-space-1);
  padding: var(--fl-space-1);
  border-bottom: 1px solid var(--background-modifier-border);
  background: var(--background-primary);
}

/* --- ImportCSV modal --- */
.finance-import-csv-modal .finance-import-csv-files {
  margin-top: var(--fl-space-3);
  display: flex;
  flex-direction: column;
  gap: var(--fl-space-1);
}
.finance-import-csv-modal .finance-import-csv-preview {
  margin-top: var(--fl-space-3);
  padding: var(--fl-space-3);
  background: var(--background-modifier-form-field);
  border-radius: var(--fl-radius-sm);
  font-family: var(--font-monospace);
  font-size: 0.85em;
  max-height: 240px;
  overflow: auto;
}

/* ============================================================================
   6. SVG ICON HARDENING — mobile-icons-fix continuity
   Ensures icons render correctly on iOS where currentColor inheritance
   and explicit display are required to avoid placeholder boxes.

   .finance-plugin is the umbrella root-class set by every plugin view's
   onOpen() — it catches any new icon site without needing per-class
   additions here. Never set fill here: every icon is a Lucide line drawing,
   a fill turns it into a blob (tests/iconCss.test.ts).
   ============================================================================ */

.finance-plugin svg,
.finance-dashboard-grid svg,
.finance-dashboard-card svg,
.ledger-filter-bar svg,
.finance-import-csv-modal svg,
.fl-card svg,
.fl-acct-chip svg {
  color: currentColor;
  display: inline-block;
  vertical-align: middle;
}

/* ============================================================================
   7. VIEW STRUCTURE & UTILITIES
   Replaces the former inline cssText/style assignments in every view + modal
   (Obsidian guideline: no static inline styles). Values mirror the previous
   inline rules; trivial spacing/font deltas were normalised onto the --fl-*
   scale below. Adopted by src/views/* and src/ui/*.
   ============================================================================ */

body {
  --fl-fs-xs: 0.75em;
  --fl-fs-sm: 0.8em;
  --fl-fs-md: 0.85em;
  --fl-fs-lg: 0.9em;
}

/* --- View shells --- */
.fl-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
.finance-dashboard {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: auto;
  padding: var(--fl-space-2);
}
.finance-dashboard__title {
  margin: 4px 0 12px;
  font-size: 1em;
}

/* --- Scrollable region that fills the remaining height --- */
.fl-scroll {
  flex: 1;
  overflow: auto;
}

/* --- Header / footer / toolbar bars --- */
.fl-view-header {
  display: flex;
  align-items: center;
  gap: var(--fl-space-2);
  padding: 6px 8px;
  border-bottom: 1px solid var(--background-modifier-border);
  flex-shrink: 0;
}
.fl-view-footer {
  padding: 4px 8px;
  border-top: 1px solid var(--background-modifier-border);
  font-size: var(--fl-fs-sm);
  flex-shrink: 0;
}
.fl-range-bar { flex-wrap: wrap; align-items: flex-end; }
.fl-toolbar {
  display: flex;
  gap: var(--fl-space-1);
  padding: 6px;
  border-bottom: 1px solid var(--background-modifier-border);
}

/* --- Data tables (Ledger / Saldo / Category / TBC) --- */
.fl-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fl-fs-md);
}
.fl-table th {
  padding: 4px 8px;
  text-align: left;
  position: sticky;
  top: 0;
  background: var(--background-primary);
  border-bottom: 1px solid var(--background-modifier-border);
  white-space: nowrap;
}
.fl-table td {
  padding: 3px 8px;
}
/* Die Mindestbreite hält kurze Kontonamen in einer Zeile: die Tabelle ist breiter als eine Seitenleiste, jede Spalte schrumpft sonst auf ihr längstes Stück. */
.fl-table td.fl-acct-cell {
  min-width: 11em;
}
/* Ein Name über mehrere Zeilen berührt sonst die Rundung. */
.fl-acct-cell .fl-acct-chip {
  border-radius: 1em;
}
.fl-table tbody tr {
  border-bottom: 1px solid var(--background-modifier-border-hover);
}
.fl-table th.fl-sortable {
  cursor: pointer;
}
.fl-sort-arrow { color: var(--text-muted); }
.fl-toolbar button.is-active { font-weight: var(--font-semibold); background: var(--interactive-accent); color: var(--text-on-accent); }
.fl-table th.fl-num {
  text-align: right;
}

/* --- Dashboard card internals --- */
.fl-card__title {
  margin: 0 0 8px;
  font-size: var(--fl-fs-md);
  color: var(--text-muted);
}
.fl-card-link {
  margin-top: 6px;
  font-size: var(--fl-fs-sm);
  cursor: pointer;
  /* Unterstreichung über den Rahmen — siehe Dateikopf, Abschnitt Store-CSS-Lint. */
  display: inline-block;
  border-bottom: 1px dotted currentColor;
}
.fl-stat-line {
  font-size: var(--fl-fs-sm);
  padding: 2px 0;
}
.fl-stat-row {
  display: flex;
  justify-content: space-between;
  font-size: var(--fl-fs-sm);
  padding: 2px 0;
}
.fl-total-row {
  display: flex;
  justify-content: space-between;
  font-size: var(--fl-fs-md);
  font-weight: 600;
}
.fl-divider {
  border-top: 1px solid var(--background-modifier-border);
  margin: 6px 0 4px;
}

/* --- Empty / placeholder text --- */
.fl-empty {
  margin: 0;
  font-size: var(--fl-fs-sm);
  color: var(--text-muted);
}

/* --- Layout helpers --- */
.fl-row-actions {
  display: flex;
  gap: var(--fl-space-2);
  margin-top: var(--fl-space-3);
}
.fl-vstack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fl-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.fl-file-row {
  display: flex;
  align-items: center;
  gap: var(--fl-space-2);
  padding: 4px 0;
}
.fl-spacer { flex: 1; }
.fl-grow { flex: 1; }
.fl-items-center { align-items: center; }
.fl-self-end { align-self: flex-end; }

/* --- Buttons --- */
.fl-btn-compact {
  font-size: var(--fl-fs-sm);
  padding: 4px 8px;
}

/* --- Form fields --- */
.fl-field {
  width: 100%;
  margin-top: 4px;
}
.fl-filter-label {
  font-size: var(--fl-fs-xs);
  display: block;
}
.fl-filter-input {
  width: 120px;
  font-size: var(--fl-fs-sm);
}
.fl-filter-select {
  font-size: var(--fl-fs-sm);
}
.fl-vsep {
  width: 1px;
  background: var(--background-modifier-border);
  margin: 0 4px;
  align-self: stretch;
}

/* --- Surfaces (preview / code / stderr) --- */
.fl-surface {
  margin-top: var(--fl-space-2);
  padding: 6px;
  background: var(--background-secondary);
  border-radius: 4px;
  font-size: var(--fl-fs-md);
}
.fl-pre {
  white-space: pre-wrap;
  font-size: var(--fl-fs-sm);
  max-height: 200px;
  overflow: auto;
  background: var(--background-secondary);
  padding: var(--fl-space-2);
}

/* --- Hint / banner / badge --- */
.fl-section-title {
  margin: 8px;
  font-size: var(--fl-fs-lg);
}
.fl-hint {
  margin: 0 8px 8px;
  padding: 6px 8px;
  font-size: var(--fl-fs-sm);
  color: var(--text-muted);
  border: 1px solid var(--background-modifier-border);
  border-radius: 4px;
}
.fl-banner {
  padding: 6px 8px;
  background: var(--background-secondary);
  font-size: var(--fl-fs-sm);
  border-bottom: 1px solid var(--background-modifier-border);
  flex-shrink: 0;
}
.fl-info-banner {
  font-size: var(--fl-fs-sm);
  padding: 6px 8px;
  margin-bottom: 6px;
  border-left: 3px solid var(--interactive-accent);
  background: var(--background-modifier-border);
  border-radius: 3px;
  color: var(--text-muted);
}
.fl-badge {
  background: var(--interactive-accent);
  color: var(--text-on-accent);
  border-radius: 10px;
  padding: 1px 8px;
  font-size: var(--fl-fs-sm);
}

/* --- Category tree --- */
/* Selector must out-specify .fl-table td (0,1,1), else the indent var loses. */
.fl-table td.fl-tree-cell {
  padding: 3px 8px;
  padding-left: var(--fl-indent, 8px);
}
.fl-caret-spacer {
  display: inline-flex;
  width: var(--icon-xs, 14px);
  margin-right: 2px;
}
.fl-caret {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
  margin-right: 2px;
}
.fl-caret svg {
  width: var(--icon-xs, 14px);
  height: var(--icon-xs, 14px);
}

/* Inline Lucide icon inside a text line (status messages, mobile hint) */
.fl-inline-icon {
  display: inline-flex;
  align-items: center;
  vertical-align: text-bottom;
  margin-right: 4px;
}
.fl-inline-icon svg {
  width: var(--icon-s, 16px);
  height: var(--icon-s, 16px);
}

/* --- Inline utilities --- */
.fl-num { text-align: right; }
.fl-text-left { text-align: left; }
.fl-bold { font-weight: 600; }
.fl-nowrap { white-space: nowrap; }
.fl-py-1 { padding: 2px 0; }
.fl-block { display: block; }
.fl-hidden { display: none; }
.fl-clickable { cursor: pointer; }
/* Der Link liegt in der Zelle, damit die ihre Zellenrolle behält; sein ::after deckt sie ab, Klickfläche und Fokusring bleiben die Zelle. */
td.fl-clickable { position: relative; }
.fl-cell-link::after { content: ""; position: absolute; inset: 0; }
.fl-link-affordance {
  cursor: pointer;
  /* Unterstreichung über den Rahmen — siehe Dateikopf, Abschnitt Store-CSS-Lint. */
  display: inline-block;
  border-bottom: 1px dotted currentColor;
}
/* Eine anklickbare Kennzahl-Zeile (Dashboard, Top-Kategorien) bleibt eine Flex-Zeile: inline-block oben
   ließ Name und Betrag ohne Abstand aneinanderkleben. Die Linie sitzt dann an den beiden Spans. */
.fl-stat-row.fl-link-affordance {
  display: flex;
  border-bottom: none;
}
.fl-stat-row.fl-link-affordance > span {
  border-bottom: 1px dotted currentColor;
}

/* Fokusring für die mit makeActivatable bedienbaren Zeilen, Zellen, Karten und Links */
.fl-clickable:focus-visible, .fl-link-affordance:focus-visible, .fl-caret:focus-visible, .fl-card-link:focus-visible, .fl-swatch-tile:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.fl-cell-link.fl-link-affordance:focus-visible { outline: none; }
.fl-cell-link:focus-visible::after { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.fl-ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.fl-mt-1 { margin-top: 4px; }
.fl-mt-2 { margin-top: 8px; }
.fl-mr-1 { margin-right: 4px; }
.fl-mr-2 { margin-right: 8px; }
.fl-muted { color: var(--text-muted); }
.fl-error { color: var(--text-error); }
.fl-warning { color: var(--text-warning); }
.fl-success { color: var(--text-success); }
.fl-fs-xs { font-size: var(--fl-fs-xs); }
.fl-fs-sm { font-size: var(--fl-fs-sm); }
.fl-fs-md { font-size: var(--fl-fs-md); }
.fl-fs-lg { font-size: var(--fl-fs-lg); }

/* --- Rules tab --- */
.fl-rules { padding: 0 var(--fl-space-2) var(--fl-space-3); }
.fl-rules-section { margin-top: var(--fl-space-3); }
.fl-rules-actions { margin-top: var(--fl-space-2); }
/* Die Konfliktzeile trägt zwei Dateinamen als Knöpfe: sie stehen unter dem Muster, sonst drücken sie es in der Seitenleiste auf Breite null. */
.fl-rules-conflicts .setting-item:not(.setting-item-heading) { flex-wrap: wrap; row-gap: var(--fl-space-2); }
.fl-rules-conflicts .setting-item:not(.setting-item-heading) .setting-item-info { flex: 1 0 100%; }
.fl-rules-conflicts .setting-item:not(.setting-item-heading) .setting-item-control { flex-wrap: wrap; justify-content: flex-start; }
.fl-rules-history summary { cursor: pointer; font-weight: 600; }
.fl-rebuild-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--fl-space-2);
}

/* Non-fatal parse diagnostics banner (H2/M1) — theme-variable based (§3) */
.fl-diagnostics-banner {
  margin: 8px 0;
  padding: 8px 12px;
  border-radius: var(--radius-s);
  border-inline-start: 3px solid var(--text-warning);
  background: var(--background-secondary);
  color: var(--text-warning);
  font-size: var(--fl-fs-sm);
}
`;
