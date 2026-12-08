import { expect, test } from '@playwright/test';
import { open, resetDb } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

test('the sidebar picks dark, light or green, and the choice is kept', async ({ page }) => {
  await open(page, 'week');
  const html = page.locator('html');
  const picker = page.getByRole('radiogroup', { name: 'Theme' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(picker.getByRole('radio', { name: 'Dark theme' })).toBeChecked();

  await picker.getByRole('radio', { name: 'Green theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'green');
  await expect(picker.getByRole('radio', { name: 'Green theme' })).toBeChecked();
  await expect(picker.getByRole('radio', { name: 'Dark theme' })).not.toBeChecked();

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'green');

  await picker.getByRole('radio', { name: 'Light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('the command palette switches themes', async ({ page }) => {
  await open(page, 'month');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('green theme');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'green');
});
