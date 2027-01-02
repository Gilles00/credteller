import { expect, it } from 'vitest';

import { csv } from './csv.ts';

const one = (text: string): string => csv([[text]]).slice(1, -2);

it.each([
  ['=1+1', `"'=1+1"`],
  ['=HYPERLINK("http://x.example","Open")', `"'=HYPERLINK(""http://x.example"",""Open"")"`],
  ['+256772000905', `"'+256772000905"`],
  ['-5', `"'-5"`],
  ['@SUM(A1)', `"'@SUM(A1)"`],
  [' =1+1', `"' =1+1"`],
  ['\t=1+1', `"'\t=1+1"`],
  ['\r\n=1+1', `"'\r\n=1+1"`],
  ['\tx', `"'\tx"`],
  ['\u200B=1+1', `"'\u200B=1+1"`],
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

it('has a row for each line, and says that it is UTF-8', () => {
  expect(
    csv([
      ['When', 'Who'],
      ['Today', 'Zoë'],
    ]),
  ).toBe('\uFEFF"When","Who"\r\n"Today","Zoë"\r\n');
});
