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
