import { expect, type Page, test } from '@playwright/test';
import { NOW, open, resetDb, seed, settled, snapshot } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const HOUR_PX = 56;

/** Screen coordinates of `hh:mm` in the `dayIndex`-th column of the time grid. */
async function slot(page: Page, dayIndex: number, minutes: number) {
  const grid = page.getByTestId('time-grid');
  const box = (await grid.boundingBox())!;
  const days = await grid.locator('.tg-day').count();
  return { x: box.x + (box.width / days) * (dayIndex + 0.5), y: box.y + (minutes / 60) * HOUR_PX };
}

test('week view: drag to create, drag to move, resize', async ({ page, request }) => {
  await open(page, 'week');
  await expect(page.getByTestId('range-title')).toContainText('30 Nov');
  const tg = page.locator('.tg-scroll');
  await tg.evaluate((el) => (el.scrollTop = 7 * 56));

  // Wednesday (index 2) 10:00 → 11:30
  const a = await slot(page, 2, 10 * 60 + 5);
  const b = await slot(page, 2, 11 * 60 + 30);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await expect(page.locator('.tg-preview')).toHaveText('10:00 – 11:30');
  await page.mouse.up();

  const dialog = page.getByRole('dialog', { name: 'New time entry' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-testid="slot"] [data-col="start"]')).toHaveText('10:00');
  await expect(dialog.locator('[data-testid="slot"] [data-col="end"]')).toHaveText('11:30');
  await page.keyboard.type('Pairing session');
  await expect(dialog.getByTestId('pill-description')).toContainText('Pairing session');
  await dialog.getByTestId('pill-project').click();
  await page.getByPlaceholder('Set project…').fill('Acme');
  await page.keyboard.press('Enter'); // creates the project
  await expect(dialog.getByTestId('pill-project')).toContainText('Acme');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(dialog).toBeHidden();

  const block = page.locator('.tg-event', { hasText: 'Pairing session' });
  await expect(block).toContainText('10:00 – 11:30');
  await expect(page.locator('.tg-dayhead').nth(2)).toContainText('1:30');

  // Move it one day right and 30 minutes later.
  const box = (await block.boundingBox())!;
  const dayWidth = (await page.locator('.tg-day').first().boundingBox())!.width;
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dayWidth, box.y + 10 + HOUR_PX / 2, { steps: 8 });
  await page.mouse.up();
  await expect(block).toContainText('10:30 – 12:00');
  await expect(page.locator('.tg-day').nth(3).locator('.tg-event')).toHaveCount(1);

  // Resize the bottom edge to 12:30.
  const moved = (await block.boundingBox())!;
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height - 2);
  await page.mouse.down();
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height - 2 + HOUR_PX / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(block).toContainText('10:30 – 12:30');

  await settled(page);
  const [entry] = (await snapshot(request)).entries;
  expect(entry.description).toBe('Pairing session');
  expect(new Date(entry.start!).toISOString()).toBe('2026-12-03T09:30:00.000Z');
  expect(new Date(entry.end!).toISOString()).toBe('2026-12-03T11:30:00.000Z');

  // Click opens the editor; delete from there, then undo from the toast.
  await block.click();
  await page.getByRole('button', { name: 'Delete entry' }).click();
  await expect(block).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
  await expect(block).toHaveCount(1);
});

test('month view shows daily and weekly totals and moves entries by drag and drop', async ({
  page,
  request,
}) => {
  await seed(request, {
    upsertEntries: [
      {
        id: 'm1',
        description: 'Planning',
        note: '',
        day: '2026-12-01',
        duration: 2 * 3_600_000,
        projectId: null,
        start: Date.parse('2026-12-01T08:00:00Z'),
        end: Date.parse('2026-12-01T10:00:00Z'),
        billable: false,
        locked: false,
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'm2',
        description: 'Review',
        note: '',
        day: '2026-12-02',
        duration: 45 * 60_000,
        projectId: null,
        start: Date.parse('2026-12-02T12:00:00Z'),
        end: Date.parse('2026-12-02T12:45:00Z'),
        billable: false,
        locked: false,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  });
  await open(page, 'month');
  await expect(page.getByTestId('range-title')).toContainText('December');
  const tue = page.locator('.mv-cell[data-day="2026-12-01"]');
  await expect(tue).toContainText('Planning');
  await expect(tue.locator('.mv-cell-total')).toHaveText('2:00');
  await expect(page.locator('.mv-week').first().locator('.mv-weektotal .v')).toHaveText('2:45');

  await tue.getByText('Planning').dragTo(page.locator('.mv-cell[data-day="2026-12-04"]'));
  await expect(page.locator('.mv-cell[data-day="2026-12-04"]')).toContainText('Planning');
  await settled(page);
  const moved = (await snapshot(request)).entries.find((e) => e.id === 'm1')!;
  expect(new Date(moved.start!).toISOString()).toBe('2026-12-04T08:00:00.000Z');

  // Clicking a day number opens the day view.
  await page.locator('.mv-cell[data-day="2026-12-02"] .mv-daynum').click();
  await expect(page.locator('.view[data-view="day"]')).toBeVisible();
  await expect(page.getByTestId('day-total')).toHaveText('0:45');
});

test('keyboard navigation between views and periods', async ({ page }) => {
  await open(page, 'week');
  await page.keyboard.press('1');
  await expect(page.locator('.view[data-view="month"]')).toBeVisible();
  await page.keyboard.press(']');
  await expect(page.getByTestId('range-title')).toContainText('January');
  await page.keyboard.press('t');
  await expect(page.getByTestId('range-title')).toContainText('December');
  await page.keyboard.press('3');
  await expect(page.getByTestId('range-title')).toContainText('Wednesday');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('table');
  await page.keyboard.press('Enter');
  await expect(page.locator('.view[data-view="table"]')).toBeVisible();
  expect(NOW.getDate()).toBe(2);
});

test('the top bar: no timer, an icon for Changes, every control the same height', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  await expect(page.getByPlaceholder('What are you working on?')).toHaveCount(0);
  const changes = page.locator('header').getByRole('button', { name: 'Changes' });
  await expect(changes).toHaveText('');
  const heights = await page
    .locator('header')
    .evaluate((header) =>
      [...header.querySelectorAll<HTMLElement>(':scope > button, :scope > .seg')].map((el) =>
        Math.round(el.getBoundingClientRect().height),
      ),
    );
  expect(heights.length).toBeGreaterThanOrEqual(5); // Today, ‹, ›, the table's periods, Changes
  expect(new Set(heights)).toEqual(new Set([28]));

  // S used to start a timer; recording time belongs in another app.
  await page.keyboard.press('s');
  await settled(page);
  expect((await snapshot(request)).entries).toEqual([]);
});

test('week start can be changed from the command menu and is remembered', async ({ page }) => {
  await open(page, 'week');
  await expect(page.getByTestId('range-title')).toContainText('30 Nov – 6 Dec');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('weeks on sunday');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('range-title')).toContainText('29 Nov – 5 Dec');
  await expect(page.locator('.tg-dayhead').first()).toContainText('Sun');
  await page.reload();
  await expect(page.getByTestId('range-title')).toContainText('29 Nov – 5 Dec');
});
