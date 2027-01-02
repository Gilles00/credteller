// A file for a spreadsheet, made in the browser. What people typed, such as a name or a reason, is in it. A program such as
// Excel works out a cell that begins with one of these signs, so an apostrophe goes in front, which makes it text.
const FORMULA = /[=+\-@＝＋－＠]/u;
// The quotes around a cell only hold where a comma is the separator. Opened with a semicolon or a tab, or a line at a time, the
// text behind one is a cell of its own.
const SEPARATOR = /[;\t\r\n]/u;
// A program may skip these at the beginning of a cell.
const SKIPPED = /["\s\p{Cc}\p{Cf}]/u;

function cell(text: string): string {
  let safe = '';
  let begins = true;
  // Sign by sign, so that the time it takes only grows with the length.
  for (const sign of text) {
    if (begins && FORMULA.test(sign)) safe += "'";
    safe += sign;
    begins = SEPARATOR.test(sign) || (begins && SKIPPED.test(sign));
  }
  return `"${(/^[\t\r\n]/u.test(safe) ? `'${safe}` : safe).replaceAll('"', '""')}"`;
}

/** The first row has the names of the columns. The mark at the beginning tells Excel that the letters are UTF-8. */
export const csv = (rows: readonly (readonly string[])[]): string =>
  `\uFEFF${rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;
