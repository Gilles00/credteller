import { expect, test } from 'vitest';

import { change, levels, renamed } from './lines.ts';

test('a change says what it was and what it became', () => {
  expect(change('role', 'Cashier', 'Accountant')).toEqual(['role Cashier → Accountant']);
  expect(change('role', undefined, 'Cashier')).toEqual(['Cashier']);
  expect(change('role', 'Cashier', 'Cashier')).toEqual([]);
  expect(change('role', 'Cashier', undefined)).toEqual([]);
});

test('another name is said once, and a new or a removed one is no other name', () => {
  expect(renamed({ name: 'Collector' }, { name: 'Field officer' })).toEqual(['now called Field officer']);
  expect([renamed({}, { name: 'x' }), renamed({ name: 'x' }, {}), renamed({ name: 1 }, { name: 'x' })]).toEqual([
    [],
    [],
    [],
  ]);
});

test('only the features with another level are named', () => {
  const features = [
    { feature: 'reports', name: 'Reports' },
    { feature: 'loans', name: 'Loans' },
  ];
  const word = (level: string): string => (level === 'no' ? 'No access' : `Can ${level}`);
  expect(levels(features, { reports: 'no', loans: 'see' }, { reports: 'see', loans: 'see' }, word)).toEqual([
    'Reports: no access → can see',
  ]);
  expect(levels(features, {}, { reports: 'see', loans: 'other' }, word)).toEqual([]);
});
