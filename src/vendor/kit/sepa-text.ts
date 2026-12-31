// vendored from obsidian-kit@0.176.0, src/pure/sepa-text.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Referenz aus Bankdaten Dritter (Mandat, Gläubiger, Vertrag) als Text für Frontmatter, Titel, Callout und Tabellenzelle.
 *
 *  Erlaubt ist der Zeichensatz der SEPA-Referenzen (Buchstaben, Ziffern und `+?/-:().,' `), alles andere wird zum Unterstrich. Gewöhnliche Referenzen bleiben gleich, ein zweiter Durchgang ändert nichts.
 *  Rein. Herkunft: finance-ledger (Welle 50). */
export function sepaText(reference: string): string {
  return reference.trim().replace(/[^A-Za-z0-9+?/\-:().,' ]/g, "_");
}
