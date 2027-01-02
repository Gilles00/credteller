import { expect, it } from 'vitest';

import { csv } from './csv.ts';

const one = (text: string): string => csv([[text]]).slice(1, -2);

it.each([
  ['=1+1', `"'=1+1"`],
  ['=HYPERLINK("http://x.example","Open")', `"'=HYPERLINK(""http://x.example"",""Open"")"`],
  ['+256772000905', `"'+256772000905"`],
  ['-5', `"'-5"`],
  ['@SUM(A1)', `"'@SUM(A1)"`],
  [' =1+1', `" '=1+1"`],
  ['\t=1+1', `"'\t'=1+1"`],
  ['\r\n=1+1', `"'\r\n'=1+1"`],
  ['\tx', `"'\tx"`],
  ['\u200B=1+1', `"\u200B'=1+1"`],
  ['＝1+1', `"'＝1+1"`],
])('a cell that begins like a formula is text: %j', (text, written) => {
  expect(one(text)).toBe(written);
});

it.each([
  ['Kato, Brian', '"Kato, Brian"'],
  ['the "old" office', '"the ""old"" office"'],
  ['two\nlines', '"two\nlines"'],
  ['role Cashier → Accountant', '"role Cashier → Accountant"'],
  ['1 = 1', '"1 = 1"'],
  ['', '""'],
])('any other cell stays as it is: %j', (text, written) => {
  expect(one(text)).toBe(written);
});

it.each([
  ['left;=1+1;x', `"left;'=1+1;x"`],
  ['left\t=1+1', `"left\t'=1+1"`],
  ['left\n=1+1', `"left\n'=1+1"`],
  ['left\r\n -1', `"left\r\n '-1"`],
  ['left;"=1+1', `"left;""'=1+1"`],
  ['a;+1;@b', `"a;'+1;'@b"`],
])('nor is there a formula behind another separator: %j', (text, written) => {
  expect(one(text)).toBe(written);
});

// As a program reads a file with this separator: a quote only holds at the beginning of a cell.
function cellsOf(file: string, separator: string): string[] {
  const cells: string[] = [];
  let [text, quoted, fresh] = ['', false, true];
  for (let at = 0; at < file.length; at += 1) {
    const sign = file.charAt(at);
    if (quoted) {
      if (sign !== '"') text += sign;
      else if (file.charAt(at + 1) === '"') {
        text += sign;
        at += 1;
      } else quoted = false;
    } else if (sign === '"' && fresh) [quoted, fresh] = [true, false];
    else if (sign === separator || sign === '\r' || sign === '\n') {
      cells.push(text);
      [text, fresh] = ['', true];
    } else [text, fresh] = [text + sign, false];
  }
  return [...cells, text];
}

it('no text of four signs becomes a formula, whatever the separator is', () => {
  const signs = ['a', ';', '\t', '\r', '\n', '"', ' ', '=', '-', "'", ','];
  let texts = [''];
  const found: string[] = [];
  for (let length = 1; length <= 4; length += 1) {
    texts = texts.flatMap((text) => signs.map((sign) => text + sign));
    for (const text of texts)
      for (const separator of [',', ';', '\t'])
        if (cellsOf(csv([['x', text]]).slice(1), separator).some((cell) => /^\s*[=-]/.test(cell)))
          found.push(JSON.stringify([text, separator]));
  }
  expect(found).toEqual([]);
});

it.each(['\t', ';', ' ', '"'])('a very long text of %j takes no time', (sign) => {
  const began = performance.now();
  one(sign.repeat(200_000));
  expect(performance.now() - began).toBeLessThan(2000);
});

it('has a row for each line, and says that it is UTF-8', () => {
  expect(
    csv([
      ['When', 'Who'],
      ['Today', 'Zoë'],
    ]),
  ).toBe('\uFEFF"When","Who"\r\n"Today","Zoë"\r\n');
});
