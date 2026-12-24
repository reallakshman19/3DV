/**
 * Functionality: writes a table as CSV text for Excel.
 * Parameters: column names, and rows with one value per column.
 * Outputs: text with a byte order mark, so Excel reads it as UTF-8, commas between values and CRLF after every row.
 * Fallback: an empty value for null and undefined. Text that Excel would run as a formula, such as a reference that starts with
 * =, gets an apostrophe in front.
 */

const NUMBER = /^[+-]?\d+(\.\d+)?$/, FORMULA = /^[=+\-@\t\r]/;

export function csvText(columns, rows) {
  return `\uFEFF${[columns, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;
}

function cell(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = String(value ?? ''), safe = FORMULA.test(text) && !NUMBER.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
