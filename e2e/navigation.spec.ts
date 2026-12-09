import { expect, test } from '@playwright/test';
import { open, resetDb } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

test('zooming out leaves a fading trail of where you were', async ({ page }) => {
  await open(page, 'day');
  await page.keyboard.press('2'); // day → week
  const trail = page.getByTestId('zoom-trail');
  await expect(trail).toHaveCount(1);
  await expect(
    page.locator('.tg-day[data-day="2026-12-02"] [data-testid="zoom-trail"]'),
  ).toHaveCount(1);
  await expect(trail).toHaveCount(0, { timeout: 4000 }); // it fades and goes

  await page.keyboard.press('1'); // week → month: the whole week
  await expect(page.locator('.mv-cell [data-testid="zoom-trail"]')).toHaveCount(7);
  // Zooming in leaves nothing.
  await expect(trail).toHaveCount(0, { timeout: 4000 });
  await page.keyboard.press('3');
  await expect(trail).toHaveCount(0);
});

test('the week and day titles open a week picker and a day picker', async ({ page }) => {
  await open(page, 'week');
  const title = page.getByTestId('range-title');
  await title.click();
  const picker = page.locator('.date-picker');
  await expect(picker.locator('.dp-wk').first()).toBeVisible(); // week numbers
  await expect(picker.locator('.dp-day.selected')).toHaveCount(7); // this week, all of it
  await picker.locator('[data-day="2026-12-16"]').click();
  await expect(title).toContainText('14–20');
  await expect(title).toContainText('Week 51');

  await page.keyboard.press('3');
  await title.click();
  await expect(picker.locator('.dp-wk')).toHaveCount(0);
  await picker.locator('[data-day="2026-12-24"]').click();
  await expect(title).toContainText('Thursday 24 December');
});

test('the month title opens a month picker; every title lines up with the buttons beside it', async ({
  page,
}) => {
  await open(page, 'month');
  const title = page.getByTestId('range-title');
  const today = page.getByRole('button', { name: 'Today' });
  for (const key of ['1', '2', '3']) {
    await page.keyboard.press(key);
    const a = (await title.locator('.title-text').boundingBox())!;
    const b = (await today.boundingBox())!;
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(1.5);
  }

  await page.keyboard.press('1');
  await title.click();
  const picker = page.locator('.month-picker');
  await expect(picker.locator('.mp-month.selected')).toHaveText('Dec');
  await picker.getByRole('button', { name: 'Next year' }).click();
  await expect(page.getByTestId('month-picker-year')).toHaveText('2027');
  await picker.locator('[data-month="2027-02"]').click();
  await expect(title).toContainText('February');
  await expect(title).toContainText('2027');

  // Keyboard: arrows move, Enter picks.
  await title.click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(title).toContainText('January');
});

test('the language switch turns the app Japanese and back, and remembers it', async ({ page }) => {
  await open(page, 'week');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Changes' })).toBeVisible();

  await page.getByTestId('language-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.getByRole('button', { name: '変更履歴' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');

  await page.getByTestId('language-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Changes' })).toBeVisible();
});
