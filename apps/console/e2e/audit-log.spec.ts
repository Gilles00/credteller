// The audit log (Admin 15): the words of each line, where it leads, the search that stays in the browser, and the file.
import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import type { StaffAction, StaffAuditLog } from '@credteller/api-client';

import { ADMIN, FINANCE, axe, button, isPhone, problem, signInAs } from './made-up-answers.ts';

const HERE = '/audit-log';
const id = (figures: string): string => `6f1e1c1e-0000-4000-8000-${figures.padStart(12, '0')}`;
const PEACE = { id: id('32'), name: 'Peace Akello' };
const PEOPLE = [{ id: id('31'), name: 'Sarah Nambi' }, PEACE, { id: id('34'), name: 'Peace Auma' }];
const ROLE = { name: 'Support', opens: id('51') };
type Line = StaffAuditLog['lines'][number];

let made = 0;
const line = (action: string, more: Partial<Line> = {}): Line => {
  made += 1;
  return {
    id: id(`9${String(made)}`),
    at: '2026-12-14T08:02:05Z',
    who: 'Sarah Nambi',
    action: action as StaffAction,
    about: { name: PEACE.name, opens: PEACE.id },
    old: {},
    new: {},
    reason: null,
    ...more,
  };
};

/** Answers what is asked for, and tells what was asked, but for the one line that comes with everyone's names. */
async function log(
  page: Page,
  answer: (query: URLSearchParams) => Pick<StaffAuditLog, 'lines' | 'next'>,
  people: StaffAuditLog['people'] = PEOPLE,
): Promise<string[]> {
  const asked: string[] = [];
  await page.route('**/api/v1/staff/audit-log*', async (route) => {
    const { search, searchParams } = new URL(route.request().url());
    const names = searchParams.get('lines') === '1';
    if (!names) asked.push(search);
    await route.fulfill({ json: { people, ...(names ? { lines: [], next: null } : answer(searchParams)) } });
  });
  return asked;
}
const shown = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
/** The rows as people see them: of the table, or of the list on a phone. */
const rows = (page: Page) =>
  isPhone(page) ? page.getByRole('list', { name: 'Audit log' }).getByRole('listitem') : page.locator('tbody tr');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Name of a member of staff' });
const exporting = (page: Page) => button(page, 'Export CSV').filter({ visible: true });

const fits = async (page: Page): Promise<void> => {
  expect(await axe(page)).toEqual([]);
  const size = page.viewportSize();
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);
};

async function file(page: Page): Promise<{ name: string; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), exporting(page).click()]);
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
}

test.beforeEach(async ({ page }) => {
  await signInAs(page, ADMIN);
});

test('a main admin reads who did what, and a line leads to the user or the role', async ({ page }) => {
  const lines = [
    line('staff_role_changed', { old: { role: 'Support' }, new: { role: 'Viewer' }, reason: 'Another team' }),
    line('staff_role_edited', {
      about: ROLE,
      old: { flags: 'no', rights: ['see_full_nin'] },
      new: { name: 'Support', flags: 'change', rights: ['suspend_lender'] },
      reason: 'More work.',
    }),
    line('staff_invited', { new: { name: PEACE.name, role: 'Finance officer' } }),
    line('staff_new_app', { who: PEACE.name }),
    line('staff_app_taken_away', { about: { name: PEACE.name, opens: null }, reason: 'Lost the phone' }),
    line('staff_role_made', { about: ROLE, new: { name: 'Support', flags: 'see', rights: ['see_full_nin'] } }),
  ];
  await log(page, () => ({ lines, next: null }));
  await page.goto(HERE);
  const said = [
    ["Changed a user's role", 'Peace Akello · role Support → Viewer · Another team'],
    [
      'Changed a role',
      'Support · Flags: no access → can change · can no longer see a full NIN · can now suspend a lender · More work.',
    ],
    ['Added a user', 'Peace Akello · Finance officer'],
    ['Set up an authenticator app', isPhone(page) ? 'by Peace Akello' : 'Peace Akello'],
    ['Took an authenticator app away', 'Peace Akello · Lost the phone'],
    ['Made a role', 'Support · can see a full NIN'],
  ] as const;
  await expect(rows(page)).toHaveCount(said.length);
  for (const [at, [what, details]] of said.entries()) {
    await expect(rows(page).nth(at)).toContainText(what);
    await expect(rows(page).nth(at)).toContainText(details);
  }
  for (const [at, href] of [`/users/${PEACE.id}`, `/users/roles/${ROLE.opens}`].entries())
    await expect(rows(page).nth(at).getByRole('link')).toHaveAttribute('href', href);
  await expect(rows(page).nth(3).getByRole('link')).toHaveAttribute('href', `/users/${PEACE.id}`);
  await expect(rows(page).nth(4).getByRole('link')).toHaveCount(0);
  await fits(page);
});

test('every kind has words of its own, and one that is new has some too', async ({ page }) => {
  const WORDS: Record<StaffAction, string> = {
    staff_invited: 'Added a user',
    staff_invited_again: 'Sent an invitation again',
    staff_invitation_cancelled: 'Cancelled an invitation',
    staff_joined: 'Joined',
    staff_new_password: 'Chose a new password',
    staff_may_choose_password: 'Was allowed to choose a new password',
    staff_new_app: 'Set up an authenticator app',
    staff_app_taken_away: 'Took an authenticator app away',
    staff_other_phone: 'Moved the app to another phone',
    staff_new_codes: 'Made new codes for a lost phone',
    staff_role_changed: "Changed a user's role",
    staff_turned_off: "Turned off a user's access",
    staff_turned_on: "Turned on a user's access",
    staff_role_made: 'Made a role',
    staff_role_edited: 'Changed a role',
    staff_role_taken_away: 'Took a role away',
  };
  const lines = [...Object.keys(WORDS).map((action) => line(action)), line('something_new')];
  await log(page, () => ({ lines, next: null }));
  await page.goto(HERE);
  await expect(rows(page)).toContainText([...Object.values(WORDS), 'Changed something']);
  await expect(page.getByText(/_/)).toHaveCount(0);
});

test('the search sends who it found, and never what was typed', async ({ page }) => {
  const asked = await log(page, (query) => ({
    lines: query.has('person') ? [line('staff_joined')] : [line('staff_joined'), line('staff_role_made')],
    next: null,
  }));
  await page.goto(HERE);
  await expect(rows(page)).toHaveCount(2);
  await search(page).pressSequentially('pEACE');
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('radio', { name: 'Users' }).check();
  await expect.poll(() => asked.length).toBe(3);
  const both = `person=${PEACE.id}&person=${id('34')}`;
  expect(asked[1]).toBe(`?${both}`);
  expect([...new URLSearchParams(asked[2])].toSorted()).toEqual(
    [...new URLSearchParams(`only=users&${both}`)].toSorted(),
  );
  await search(page).fill('CM12345678ABCD');
  await expect(page.getByRole('heading', { name: 'Nobody found' })).toBeVisible();
  await expect(exporting(page)).toBeDisabled();
  await fits(page);
  expect(asked).toHaveLength(3);
  expect(page.url()).not.toContain('CM1');
});

test('a name that too many people have asks for more of it, and leaves nobody out in silence', async ({ page }) => {
  const many = Array.from({ length: 31 }, (_, n) => ({ id: id(`7${String(n)}`), name: `Grace ${String(n)}` }));
  const asked = await log(page, () => ({ lines: [line('staff_joined')], next: null }), many);
  await page.goto(HERE);
  await search(page).fill('grace');
  await expect(page.getByRole('heading', { name: 'Too many people' })).toBeVisible();
  await expect(exporting(page)).toBeDisabled();
  expect(asked).toEqual(['']);
});

test('the file has every page of what was chosen, and a formula in it is text', async ({ page }) => {
  const [first, second] = [
    line('staff_turned_off', { reason: '=HYPERLINK("http://x.example")' }),
    line('staff_role_made', { about: { name: '=1+1', opens: null }, who: '+256 "Sarah"' }),
  ];
  const asked = await log(page, (query) =>
    query.get('lines') === '500' && query.get('after') === null
      ? { lines: [first], next: first.id }
      : { lines: [second], next: null },
  );
  await page.goto(HERE);
  await page.getByRole('radio', { name: 'Users' }).check();
  await expect(rows(page)).toHaveCount(1);
  const { name, text } = await file(page);
  expect(name).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(text).toBe(
    [
      '\uFEFF"When","Admin","Action","Details"',
      `"2026-12-14 11:02:05","Sarah Nambi","Turned off a user's access","Peace Akello · =HYPERLINK(""http://x.example"")"`,
      `"2026-12-14 11:02:05","'+256 ""Sarah""","Made a role","'=1+1"`,
      '',
    ].join('\r\n'),
  );
  const pages = asked.filter((query) => query.includes('lines=500')).map((query) => new URLSearchParams(query));
  expect(pages.map((query) => [query.get('only'), query.get('after')])).toEqual([
    ['users', null],
    ['users', first.id],
  ]);
});

test('the file has only whom the search found, and a second tap makes no second one', async ({ page }) => {
  const asked = await log(page, () => ({ lines: [line('staff_joined')], next: null }));
  await page.goto(HERE);
  await search(page).fill('akello');
  await expect.poll(() => asked.length).toBe(2);
  let goOn = (): void => undefined;
  const held = new Promise<void>((done) => (goOn = done));
  await page.route(/audit-log\?.*lines=500/, async (route) => {
    await held;
    await route.fallback();
  });
  const download = page.waitForEvent('download');
  await exporting(page).click();
  await expect(exporting(page)).toHaveAttribute('aria-busy', 'true');
  await exporting(page).click({ force: true }); // As a person can, also on a busy button.
  goOn();
  await download;
  const files = asked.filter((query) => query.includes('lines=500')).map((query) => new URLSearchParams(query));
  expect(files.map((query) => query.getAll('person'))).toEqual([[PEACE.id]]);
});

test('who was signed out meanwhile goes to sign in, and the list goes from the screen', async ({ page }) => {
  await log(page, () => ({ lines: [line('staff_joined')], next: null }));
  await page.goto(HERE);
  await expect(rows(page)).toHaveCount(1);
  await page.route(/audit-log\?.*lines=500/, (route) => route.fulfill(problem(401, 'NOT_SIGNED_IN')));
  await exporting(page).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(rows(page)).toHaveCount(0);
});

test('an empty log and an empty search say so, and a list that did not load can be tried again', async ({ page }) => {
  await log(page, () => ({ lines: [], next: null }));
  await page.route('**/api/v1/staff/audit-log*', (route) => route.fulfill(problem(403, 'NOT_ALLOWED')), { times: 1 });
  await page.goto(HERE);
  await button(page, 'Try again').click();
  await expect(page.getByRole('heading', { name: 'Nothing yet' })).toBeVisible();
  await fits(page);
  await search(page).fill('akello');
  await expect(page.getByRole('heading', { name: 'Nothing found' })).toBeVisible();
  await expect(search(page)).toHaveAttribute('autocomplete', 'off');
});

test('half a file is never saved', async ({ page }) => {
  await log(page, () => ({ lines: [line('staff_joined')], next: id('1') }));
  let saved = 0;
  page.on('download', () => (saved += 1));
  await page.goto(HERE);
  await expect(rows(page)).toHaveCount(1);
  await page.route(/audit-log\?.*after=/, (route) => route.fulfill(problem(503, 'UNAVAILABLE')));
  await exporting(page).click();
  await expect(shown(page, "The file wasn't made")).toBeVisible();
  await expect(exporting(page)).toBeEnabled();
  await fits(page);
  expect(saved).toBe(0);
});

test('a long list goes on where it stopped', async ({ page }) => {
  const [first, second] = [line('staff_joined'), line('staff_role_made', { about: ROLE })];
  const asked = await log(page, (query) =>
    query.get('after') === null ? { lines: [first], next: first.id } : { lines: [second], next: null },
  );
  await page.goto(HERE);
  await button(page, 'Show more').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText('That is everything.')).toBeFocused();
  expect(asked).toEqual(['', `?after=${first.id}`]);
});

test('nobody else opens it, and nothing is asked for them', async ({ page }) => {
  await signInAs(page, FINANCE);
  let asked = 0;
  await page.route('**/api/v1/staff/audit-log*', async (route) => {
    asked += 1;
    await route.fulfill(problem(403, 'NOT_ALLOWED'));
  });
  await page.goto(HERE);
  await expect(page.getByRole('heading', { name: "You can't open Audit log" })).toBeVisible();
  await expect(button(page, 'Export CSV')).toHaveCount(0);
  expect(asked).toBe(0);
});
