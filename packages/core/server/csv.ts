/** Spreadsheets run cells that start with these as formulas, so customer-typed text must not start with one. */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | number | null): string {
  if (typeof value === "number") return String(value);
  const text = value ?? "";
  return `"${(FORMULA_START.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

export type CsvRow = Record<string, string | number | null>;

export function toCsv(rows: CsvRow[]): string {
  const headers = Object.keys(rows[0] ?? { "No records": "" });
  return [headers.map(cell).join(","), ...rows.map((row) => headers.map((header) => cell(row[header] ?? null)).join(","))].join("\r\n");
}
