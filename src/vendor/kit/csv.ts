// vendored from code-kit@0.148.1, src/ts/pure/csv.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// New in code-kit (Welle 48, C12/D13/F27). Reader: finance-ledger `core/csv/reader.ts`; writer: health-vitals
// `core/serialize.ts` (`toCsv`), both in obsidian-kit `src/apps/`.
//
// RFC 4180, with one deviation of the reader, as Python's `csv.reader` does: a quote in the MIDDLE of an unquoted field is
// content, not an error (bank exports carry that in free text). Lone CR ends a row too; empty lines are no record.
//
// The defaults are the RFC's (`,`, and `\r\n` on writing); a bank export is read with `{ delimiter: ";" }`.

export interface CsvOptions {
  /** One character. Default `,`. */
  delimiter?: string;
  /** One character. Default `"`. */
  quote?: string;
}

/** One record. */
export type CsvRow = string[];

function singleChars(delimiter: string, quote: string): void {
  const bad = (c: string): boolean => c.length !== 1 || c === "\r" || c === "\n";
  if (bad(delimiter) || bad(quote) || delimiter === quote) throw new RangeError("csv: delimiter and quote must be two different single characters");
}

/** Reader that keeps its state across chunks: `push(chunk)` returns the rows completed by it, `flush()` the last one without a
 *  line end. A BOM at the start of the first chunk is dropped (it would end up in the first header). */
export class CsvTokenizer {
  private readonly delimiter: string;
  private readonly quote: string;
  private field = "";
  private row: CsvRow = [];
  private inQuotes = false;
  /** A quote inside a quoted field: escape or end, the next character decides. */
  private pendingQuote = false;
  /** The last character was CR: a LF right behind it belongs to it. */
  private pendingCr = false;
  /** A quote or delimiter was seen in this row (so `""` is a record). */
  private rowStarted = false;
  private atStart = true;

  constructor(options: CsvOptions = {}) {
    this.delimiter = options.delimiter ?? ",";
    this.quote = options.quote ?? '"';
    singleChars(this.delimiter, this.quote);
  }

  push(chunk: string): CsvRow[] {
    const rows: CsvRow[] = [];
    let text = chunk;
    if (this.atStart && text !== "") {
      this.atStart = false;
      if (text.startsWith("\uFEFF")) text = text.slice(1);
    }
    for (const char of text) this.consume(char, rows);
    return rows;
  }

  /** @throws Error when the text ends inside a quoted field. */
  flush(): CsvRow[] {
    if (this.pendingQuote) {
      this.pendingQuote = false;
      this.inQuotes = false;
    }
    if (this.inQuotes) throw new Error("CSV ends inside a quoted field");
    const rows: CsvRow[] = [];
    this.endRow(rows);
    return rows;
  }

  private consume(char: string, rows: CsvRow[]): void {
    if (this.pendingCr) {
      this.pendingCr = false;
      if (char === "\n") return;
    }
    if (this.pendingQuote) {
      this.pendingQuote = false;
      if (char === this.quote) {
        this.field += this.quote;
        return;
      }
      this.inQuotes = false;
      // The character falls through to the handling outside of quotes.
    }
    if (this.inQuotes) {
      if (char === this.quote) this.pendingQuote = true;
      else this.field += char;
      return;
    }
    if (char === this.quote && this.field === "") {
      this.inQuotes = true;
      this.rowStarted = true;
    } else if (char === this.delimiter) {
      this.row.push(this.field);
      this.field = "";
      this.rowStarted = true;
    } else if (char === "\n" || char === "\r") {
      this.pendingCr = char === "\r";
      this.endRow(rows);
    } else {
      this.field += char;
      this.rowStarted = true;
    }
  }

  private endRow(rows: CsvRow[]): void {
    if (!this.rowStarted && this.field === "" && this.row.length === 0) return;
    this.row.push(this.field);
    rows.push(this.row);
    this.row = [];
    this.field = "";
    this.rowStarted = false;
  }
}

/** A whole CSV text as rows. */
export function parseCsv(text: string, options: CsvOptions = {}): CsvRow[] {
  const tokenizer = new CsvTokenizer(options);
  const rows = tokenizer.push(text);
  for (const row of tokenizer.flush()) rows.push(row);
  return rows;
}

/** No cell with content (bank exports like to end with such rows). */
export function isBlankRow(row: CsvRow): boolean {
  return row.every((cell) => cell.trim() === "");
}

export interface CsvWriteOptions extends CsvOptions {
  /** Line end between records. Default `\r\n` (RFC 4180); `\n` for a file that lives in a vault. */
  eol?: "\r\n" | "\n";
  /** What to do with a cell that a spreadsheet would run as a formula (starts with `=`, `+`, `-`, `@`, tab or CR, also in their
   *  full-width forms). `escape` (default) puts `'` in front, also behind a `;` or tab inside the cell; a signed number (`-12,50`, `+3`, `-1e5`) is left as it is.
   *  `keep` writes every cell byte for byte, for data that only programs read. */
  formulas?: "escape" | "keep";
}

const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/;
/** Digits and separators behind an optional sign: nothing a spreadsheet can run. Linear (the runs cannot overlap). */
const PLAIN_NUMBER = /^[+-]?\d[\d.,]*(?:[eE][+-]?\d+)?%?$/;

/** A formula start behind a `;` or a tab inside a cell: a spreadsheet that splits at that character makes a cell of its own of
 *  what follows (quoting does not help, a quote in the middle of a line is content for that reader). Quotes in between count,
 *  `;""=1` reads as `=1`. A signed number up to the next separator stays. Linear (each run belongs to one separator). */
const INNER_FORMULA = /([;\t])("*)(?=[=+\-@＝＋－＠])(?![+-]\d[\d.,]*(?:[;\t\r\n"]|$))/g;

/** After a line break only `=` and `@`: a reader that ends the row there would run them; `-` and `+` would hit ordinary lists. */
const LINE_FORMULA = /([\r\n])("*)(?=[=@＝＠])/g;

function escapeFormulas(cell: string, delimiter: string): string {
  const inner = cell
    .replace(INNER_FORMULA, (match: string, sep: string, quotes: string) => (sep === delimiter ? match : `${sep}'${quotes}`))
    .replace(LINE_FORMULA, "$1'$2");
  return FORMULA_START.test(cell) && !PLAIN_NUMBER.test(cell) ? `'${inner}` : inner;
}

/** One cell as it stands in the file: quoted only when needed, quotes doubled. A lone CR counts, for a parser it ends a row. */
export function csvCell(cell: string, options: CsvWriteOptions = {}): string {
  const delimiter = options.delimiter ?? ",";
  const quote = options.quote ?? '"';
  const text = (options.formulas ?? "escape") === "escape" ? escapeFormulas(cell, delimiter) : cell;
  if (!text.includes(delimiter) && !text.includes(quote) && !text.includes("\r") && !text.includes("\n")) return text;
  return `${quote}${text.split(quote).join(quote + quote)}${quote}`;
}

/** Header and rows as CSV text, without a line end after the last record.
 *
 *  **Limit of the formula escape:** besides the cell start it covers what follows a `;` or a tab inside a cell (a spreadsheet
 *  that splits there although the file is `,`-separated) and `=`/`@` after a line break. NOT covered: `+`/`-` after a line break, and
 *  a `,` inside a `;` file read with the other delimiter. Measured in LibreOffice 26.8.3 (review Welle 49): the own delimiter and `;`
 *  hold, a line break and a `,` in a `;` file became formulas; Excel is not measured. The `'` changes real text (`x;-y` → `x;'-y`). */
export function toCsv(headers: readonly string[], rows: readonly (readonly string[])[], options: CsvWriteOptions = {}): string {
  const delimiter = options.delimiter ?? ",";
  const quote = options.quote ?? '"';
  singleChars(delimiter, quote);
  // A record without cells or of one empty cell would be an empty line, which is no record: write it quoted.
  const line = (r: readonly string[]): string => (r.length === 0 || (r.length === 1 && r[0] === "") ? quote + quote : r.map((c) => csvCell(c, options)).join(delimiter));
  return [headers, ...rows].map(line).join(options.eol ?? "\r\n");
}
