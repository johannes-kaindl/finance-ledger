// vendored from obsidian-kit@0.171.0, src/apps/finance-ledger/core/accounts/kontoTyp.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Kontotyp eines Kontos: Vermögen, Schuld, Einnahme, Ausgabe, Eigenkapital.
 *
 * Der Typ ist eine Eigenschaft des Kontos, nicht seines Namens. Quelle ist der Kontenplan
 * (`accounts.ledger`): eine `account`-Direktive trägt den Typ als hledger-Tag (`; type: A`). Fehlt der
 * Eintrag, fällt die Auflösung auf die Wurzel des Namens zurück (deutsch wie bisher, dazu die englischen
 * hledger-Namen). Ein Kontenplan ohne Tags verhält sich daher wie vor dieser Funktion.
 *
 * obsidian-frei: lebt im Kern und läuft in Node.
 */

import { accountDeclarations, declaredType } from '../../../../kit/hledger-accounts';

export type KontoTyp = 'asset' | 'liability' | 'income' | 'expense' | 'equity';

/** Typ je Konto-Name aus den `account`-Direktiven; ein Eintrag gilt auch für alle Unterkonten. */
export interface Kontenplan {
  readonly typen: ReadonlyMap<string, KontoTyp>;
}

export const KEIN_KONTENPLAN: Kontenplan = { typen: new Map() };

/** Wurzelsegment → Typ, wenn der Kontenplan nichts sagt. Deutsch zuerst: das ist der gewachsene Bestand. */
const WURZEL_TYP: ReadonlyMap<string, KontoTyp> = new Map<string, KontoTyp>([
  ['Aktiva', 'asset'],
  ['Passiva', 'liability'],
  ['Einnahmen', 'income'],
  ['Ausgaben', 'expense'],
  ['Eigenkapital', 'equity'],
  ['Assets', 'asset'],
  ['Liabilities', 'liability'],
  ['Income', 'income'],
  ['Revenues', 'income'],
  ['Expenses', 'expense'],
  ['Equity', 'equity'],
]);

/** hledger-Typwerte (Kürzel und Langform, ohne Groß-/Kleinschreibung) → Typ. `C` (Cash) ist ein Vermögenskonto, `V` (Conversion) und `U` (UnrealisedGain) gehören zum Eigenkapital, `G` (Gain) zu den Einnahmen.
 *  Die Reihe zählt: trägt ein Konto mehrere Typen, nimmt hledger den hier letzten, gleich in welcher Zeile er steht (gemessen an 1.52.1, 72 Paare). */
const TAG_TYPEN: readonly (readonly [string, string, KontoTyp])[] = [
  ['a', 'asset', 'asset'],
  ['l', 'liability', 'liability'],
  ['e', 'equity', 'equity'],
  ['r', 'revenue', 'income'],
  ['x', 'expense', 'expense'],
  ['c', 'cash', 'asset'],
  ['v', 'conversion', 'equity'],
  ['g', 'gain', 'income'],
  ['u', 'unrealisedgain', 'equity'],
];

/** Liest die `account`-Direktiven mit `type:`-Tag aus dem Text einer `accounts.ledger`, wie hledger sie liest. */
export function parseKontenplan(text: string): Kontenplan {
  const typen = new Map<string, KontoTyp>();
  const rang = new Map<string, number>();
  const zeilen = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const d of accountDeclarations(zeilen).accounts) {
    const tag = declaredType(zeilen, d)?.toLowerCase();
    const r = TAG_TYPEN.findIndex(([kurz, lang]) => tag === kurz || tag === lang);
    const typ = TAG_TYPEN[r]?.[2];
    if (typ === undefined || r <= (rang.get(d.name) ?? -1)) continue;
    rang.set(d.name, r);
    typen.set(d.name, typ);
  }
  return { typen };
}

/** Typ eines Kontos: Eintrag im Kontenplan (genauestes Konto oder Vorfahre), sonst die Wurzel des Namens. */
export function kontoTyp(konto: string, plan: Kontenplan = KEIN_KONTENPLAN): KontoTyp | undefined {
  if (plan.typen.size > 0) {
    const teile = konto.split(':');
    for (let n = teile.length; n >= 1; n--) {
      const typ = plan.typen.get(teile.slice(0, n).join(':'));
      if (typ) return typ;
    }
  }
  const doppelpunkt = konto.indexOf(':');
  if (doppelpunkt < 0) return undefined;
  return WURZEL_TYP.get(konto.slice(0, doppelpunkt));
}

export function istKontoTyp(konto: string, typ: KontoTyp, plan: Kontenplan = KEIN_KONTENPLAN): boolean {
  return kontoTyp(konto, plan) === typ;
}
