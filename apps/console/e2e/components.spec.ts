import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { HIDDEN_ORIGIN } from '../playwright.config.ts';

const axe = async (page: Page): Promise<unknown> => (await new AxeBuilder({ page }).analyze()).violations;
const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 1024;

test('the page isn’t there unless the server is told to show it', async ({ request }) => {
  expect((await request.get('/components')).status()).toBe(200);
  expect((await request.get(`${HIDDEN_ORIGIN}/components`)).status()).toBe(404);
});

test('everyone can use every component, and nothing is wider than the screen', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/components');
  await expect(page.getByRole('heading', { level: 1, name: 'Components' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

for (const show of ['signed-out', 'being-updated']) {
  test(`the page "${show}" can be used by everyone and has one title`, async ({ page }) => {
    await page.goto(`/components?show=${show}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(await axe(page)).toEqual([]);
  });
}

test('every touch target is at least 44 px', async ({ page }) => {
  await page.goto('/components');
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, a, input:not([type=hidden]), select')]
      .map((element) => ({
        box: element.getBoundingClientRect(),
        name: `${element.tagName} ${element.id} ${element.ariaLabel ?? element.textContent}`,
      }))
      .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
      .map(({ box, name }) => `${String(box.width)}x${String(box.height)} ${name}`),
  );
  expect(small).toEqual([]);
});

test('the keyboard reaches everything, and the focus can always be seen', async ({ page }) => {
  await page.goto('/components');
  const seen = new Set<string>();
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const near = [element, element.closest('label'), ...(element.closest('label')?.querySelectorAll('span') ?? [])];
      return {
        name: element.getAttribute('aria-label') ?? element.textContent.trim().slice(0, 40),
        ring: near.some((part) => part && getComputedStyle(part).boxShadow.includes('254, 187, 27')),
        what: `${element.tagName} ${element.getAttribute('type') ?? ''} ${element.id}`,
      };
    });
    if (!stop) break;
    expect(stop.ring, `${stop.what} ${stop.name}`).toBe(true);
    seen.add(stop.name);
  }
  for (const name of ['Check borrower', 'Clear search', 'All 42', 'More for Nakato Sarah', 'Go to Collections']) {
    expect([...seen]).toContain(name);
  }
});

test('the search field is emptied by its button, which gives the focus back', async ({ page }) => {
  await page.goto('/components');
  const field = page.getByRole('searchbox', { name: 'Search borrowers' });
  await expect(field).toHaveValue('Nakato');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
});

test('the pop-up is a sheet on a phone and in the middle of a desktop', async ({ page }) => {
  await page.goto('/components');
  await page.getByRole('button', { name: 'Not saved' }).click();
  const dialog = page.getByRole('dialog', { name: "It wasn't saved" });
  await expect(dialog).toBeVisible();
  expect(await axe(page)).toEqual([]);
  const box = await dialog.boundingBox();
  const screen = page.viewportSize();
  if (!box || !screen) throw new Error('no pop-up');
  if (isPhone(page)) {
    expect(box.width).toBe(screen.width);
    expect(Math.round(box.y + box.height)).toBe(screen.height);
  } else {
    expect(box.width).toBe(520);
    expect(Math.abs(box.y - (screen.height - box.height) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.x - (screen.width - box.width) / 2)).toBeLessThanOrEqual(1);
  }
});

test('the pop-up keeps the focus inside, and gives it back when Escape closes it', async ({ page }) => {
  await page.goto('/components');
  const opener = page.getByRole('button', { name: 'Open a pop-up' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Close the loan' });
  await expect(dialog.getByLabel('Reason')).toBeFocused();
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press('Tab');
    const outside = await page.evaluate(
      () => document.activeElement !== document.body && !document.activeElement?.closest('dialog'),
    );
    expect(outside).toBe(false);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('a tap beside the pop-up closes it, and a tap inside doesn’t', async ({ page }) => {
  await page.goto('/components');
  await page.getByRole('button', { name: 'Open a pop-up' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close the loan' });
  await dialog.getByRole('heading').click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(dialog).toBeHidden();
});

test('nothing closes the pop-up while it is saving', async ({ page }) => {
  await page.goto('/components');
  await page.getByRole('button', { name: 'Open one that is saving' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close the loan' });
  await expect(dialog).toBeVisible();
  for (let time = 0; time < 3; time += 1) await page.keyboard.press('Escape');
  await page.mouse.click(10, 10);
  await expect(dialog).toBeVisible();
});

test('the menu works with the keyboard alone', async ({ page }) => {
  await page.goto('/components');
  const button = page.getByRole('button', { name: 'More for Nakato Sarah' });
  const row = (name: string) => page.getByRole('menuitem', { name });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(row('Edit')).toBeFocused();
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press('ArrowUp');
  await expect(row('Cancel the loan')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row('Edit')).toBeFocused();
  await page.keyboard.press('End');
  await expect(row('Cancel the loan')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Chosen: user')).toBeVisible();
  await expect(button).toBeFocused();
});

test('the menu stays on the screen, and closes with a tap beside it', async ({ page }) => {
  await page.goto('/components');
  await page.getByRole('button', { name: 'More for Nakato Sarah' }).click();
  const box = await page.getByRole('menu').boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await page.getByRole('heading', { name: 'On top of the page' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('a message goes away by itself, and stays when it has an action', async ({ page }) => {
  await page.clock.install();
  await page.goto('/components');
  await page.getByRole('button', { name: 'Say something', exact: true }).click();
  await expect(page.getByText('Repayment saved')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.clock.runFor(7000);
  await expect(page.getByText('Repayment saved')).toHaveCount(0);
  await page.getByRole('button', { name: 'Say something with an action' }).click();
  await page.clock.runFor(60_000);
  await expect(page.getByText('Loan closed')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Chosen: undo')).toBeVisible();
  await expect(page.getByText('Loan closed')).toHaveCount(0);
});
