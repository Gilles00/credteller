// A file for a spreadsheet, made in the browser. What people typed, such as a name or a reason, is in it. A program such as
// Excel works out a cell that begins with one of these signs, so that cell gets an apostrophe in front, which makes it text.
const BEGINS_A_FORMULA = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u;

// The quotes around a cell only hold where a comma is the separator. Opened with a semicolon or a tab, or a line at a time, the text
// behind one is a cell of its own.
const BEGINS_ONE_LATER = /([;\t\r\n]["\s\p{Cc}\p{Cf}]*)(?=[=+\-@＝＋－＠])/gu;

function cell(text: string): string {
  const safe = text.replace(BEGINS_ONE_LATER, "$1'");
  return `"${(BEGINS_A_FORMULA.test(safe) ? `'${safe}` : safe).replaceAll('"', '""')}"`;
}

/** The first row has the names of the columns. The mark at the beginning tells Excel that the letters are UTF-8. */
export const csv = (rows: readonly (readonly string[])[]): string =>
  `\uFEFF${rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;
