import { expect, test } from '@playwright/test';
import { open, resetDb } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const theme = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);

test('the theme button steps dark → light → green → dark, and green survives a reload', async ({
  page,
}) => {
  await open(page, 'week', 'dark');
  expect(await theme(page)).toBe('dark');

  await page.getByRole('button', { name: 'Switch to Light theme' }).click();
  expect(await theme(page)).toBe('light');
  await page.getByRole('button', { name: 'Switch to Green theme' }).click();
  expect(await theme(page)).toBe('green');
  // The green accent is in use.
  const accent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  );
  expect(accent).toBe('#23a26b');

  await page.reload();
  await expect(page.locator('.view[data-view="week"]')).toBeVisible();
  expect(await theme(page)).toBe('green');

  await page.getByRole('button', { name: 'Switch to Dark theme' }).click();
  expect(await theme(page)).toBe('dark');
});

test('the command menu picks a theme by name', async ({ page }) => {
  await open(page, 'week', 'dark');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('green theme');
  await page.keyboard.press('Enter');
  expect(await theme(page)).toBe('green');
});
