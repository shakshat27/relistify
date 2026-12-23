// Minimal RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF, BOM.
// Also reads what Excel really produces: semicolons, tabs and legacy encodings.

export class CsvError extends Error {}

/** Decodes a CSV file: UTF-8, UTF-16 with a BOM, or Windows-1252 (Excel's plain "CSV" format). */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * The delimiter used by the header row. Cells pasted from a spreadsheet are tab
 * separated, and Excel writes semicolons where the comma is the decimal mark.
 */
export function detectDelimiter(text: string): string {
  const header = text.replace(/^\ufeff?\s*/, "").replace(/"[^"]*"/g, "").split(/[\r\n]/, 1)[0];
  const count = (d: string) => header.split(d).length;
  return [",", ";", "\t"].reduce((best, d) => (count(d) > count(best) ? d : best));
}

export function parseCsv(text: string, delimiter = ","): string[][] {
  return parseRows(text, delimiter).filter((r) => !isBlank(r));
}

export const isBlank = (row: string[]) => row.every((cell) => cell.trim() === "");

/** Every row, blank ones included, so row numbers match the spreadsheet. */
export function parseRows(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"' && field === "") {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (quoted) throw new CsvError("Unclosed quote in CSV");
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function escapeCell(value: string) {
  // Leading = + - @ make spreadsheet apps evaluate the cell; prefix a quote.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
