// A file for a spreadsheet, made in the browser. What people typed, such as a name or a reason, is in it. A program such as
// Excel works out a cell that begins with one of these signs, so that cell gets an apostrophe in front, which makes it text.
const BEGINS_A_FORMULA = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u;

const cell = (text: string): string => `"${(BEGINS_A_FORMULA.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;

/** The first row has the names of the columns. The mark at the beginning tells Excel that the letters are UTF-8. */
export const csv = (rows: readonly (readonly string[])[]): string =>
  `\uFEFF${rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;
