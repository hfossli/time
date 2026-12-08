import { expect, test } from '@playwright/test';
import { open } from './helpers.ts';

test('the theme button cycles dark, light, pink; the cat only walks in pink', async ({ page }) => {
  await open(page, 'week');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByTestId('pink-cat')).toHaveCount(0);
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'pink');
  await expect(page.getByTestId('pink-cat')).toBeVisible();
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
});
