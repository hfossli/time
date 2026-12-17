import { expect, test } from '@playwright/test';
import { open, resetDb } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const catX = async (page: import('@playwright/test').Page) =>
  (await page.getByTestId('cat').boundingBox())!.x;

test('the Cat walks along the bottom of the window', async ({ page }) => {
  await open(page, 'week');
  const cat = page.getByTestId('cat');
  await expect(cat).toBeVisible();
  const box = (await cat.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(900, 0); // on the floor
  const before = await catX(page);
  await expect.poll(() => catX(page), { timeout: 15_000 }).not.toBe(before);
});

test('the Cat never gets in the way of a click', async ({ page }) => {
  await open(page, 'week');
  await expect(page.getByTestId('cat')).toHaveCSS('pointer-events', 'none');
});

test('the Cat sits still with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'week');
  const cat = page.getByTestId('cat');
  await expect(cat).toHaveAttribute('data-pose', 'sit');
  const before = await catX(page);
  await page.waitForTimeout(500);
  expect(await catX(page)).toBe(before);
});

test('the Cat jumps onto a floating dialog, and back down when it closes', async ({ page }) => {
  await open(page, 'week');
  const cat = page.getByTestId('cat');
  await page.locator('.tg-dayhead').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(cat).toHaveAttribute('data-on', 'dialog');
  await expect(cat).not.toHaveAttribute('data-pose', 'jump', { timeout: 3000 }); // landed
  const top = (await dialog.boundingBox())!;
  const box = (await cat.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(top.y, 0); // standing on its top edge
  expect(box.x).toBeGreaterThanOrEqual(top.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(top.x + top.width + 1);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(cat).toHaveAttribute('data-on', 'floor');
  await expect(cat).not.toHaveAttribute('data-pose', 'jump', { timeout: 3000 });
  const floor = (await cat.boundingBox())!;
  expect(floor.y + floor.height).toBeCloseTo(900, 0);
});
