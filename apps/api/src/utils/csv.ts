import { toIsoDate } from './export-cells';

// Shared CSV building for spreadsheet downloads.
//
// Every cell is quoted, and any cell that a spreadsheet would read as a
// formula (leading =, +, -, @, tab, CR, LF, or their full-width variants) is
// prefixed with an apostrophe so it renders as text instead of executing.

const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;

/** Byte order mark so Excel opens the file as UTF-8 (accents, non-Latin names). */
export const CSV_UTF8_BOM = '\uFEFF';

export type CsvCell = string | number | boolean | null | undefined;

export function neutralizeCsvFormula(value: string): string {
  return FORMULA_PREFIX_PATTERN.test(value) ? `'${value}` : value;
}

export function toCsvField(value: CsvCell): string {
  if (value === null || value === undefined) return '""';
  const text = neutralizeCsvFormula(String(value));
  return `"${text.replace(/"/g, '""')}"`;
}

/** Quoted, formula-safe cell for a string (used by the questionnaire export). */
export function toSafeCsvCell(value: string): string {
  return toCsvField(value);
}

export function toCsvRow(values: readonly CsvCell[]): string {
  return values.map(toCsvField).join(',');
}

/**
 * Builds a complete CSV document: BOM, header row, then data rows, joined
 * with CRLF (RFC 4180).
 */
export function buildCsv({
  headers,
  rows,
}: {
  headers: readonly string[];
  rows: readonly (readonly CsvCell[])[];
}): string {
  const lines = [toCsvRow(headers), ...rows.map((row) => toCsvRow(row))];
  return `${CSV_UTF8_BOM}${lines.join('\r\n')}`;
}

/** `risks-2026-12-21.csv` style attachment filename for the given date. */
export function csvExportFilename({
  prefix,
  date = new Date(),
}: {
  prefix: string;
  date?: Date;
}): string {
  return `${prefix}-${toIsoDate(date)}.csv`;
}
