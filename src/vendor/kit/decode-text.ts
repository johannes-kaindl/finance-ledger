// vendored from code-kit@0.138.0, src/ts/pure/decode-text.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Bytes to text for files whose encoding nobody states (bank CSVs, exports of old programs): strict UTF-8 first, and only
 *  if that fails Latin-1. The other order cannot work — Latin-1 takes every byte and would turn UTF-8 umlauts into mojibake.
 *  A host that reads a file as UTF-8 without `fatal` replaces each such byte with U+FFFD silently, so read the bytes.
 *
 *  "Latin-1" is what the Encoding standard makes of that label: **windows-1252**, so 0x80 is `€`, not a control character.
 *  A UTF-8 byte order mark is dropped. The guess is not a detection: bytes of another encoding come out as some text.
 *
 *  Origin: obsidian-kit `apps/finance-ledger/core/text/decode.ts` (Welle 48), unchanged. Pure, no I/O, linear. */

function toView(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

/** Never fails: every byte is a character. */
export function decodeLatin1(bytes: ArrayBuffer | Uint8Array): string {
  return new TextDecoder("latin1").decode(toView(bytes));
}

export function decodeUtf8OrLatin1(bytes: ArrayBuffer | Uint8Array): string {
  const view = toView(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(view);
  } catch {
    return decodeLatin1(view);
  }
}
