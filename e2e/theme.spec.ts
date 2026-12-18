import { expect, test } from '@playwright/test';
import { open, resetDb, seed } from './helpers.ts';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  await seed(request);
});

test('the theme button cycles dark → light → pink, and pink has Love Hearts', async ({ page }) => {
  await open(page, 'week');
  const html = page.locator('html');
  const button = page.getByRole('button', { name: 'Switch theme' });
  const hearts = page.locator('.love-hearts');

  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(hearts).toHaveCount(0);

  await button.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await button.click();
  await expect(html).toHaveAttribute('data-theme', 'pink');
  await expect(hearts.locator('.love-heart').first()).toBeAttached();

  // The hearts never get in the way of a click.
  await page.locator('.tg-event').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  // Pink is remembered.
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'pink');

  await button.click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(hearts).toHaveCount(0);
});
