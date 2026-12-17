import { expect, test } from '@playwright/test';
import type { Entry } from '../shared/types.ts';
import { open, resetDb, seed, settled, snapshot } from './helpers.ts';

const entry = (id: string, description: string, start: string, end: string): Entry => ({
  id,
  description,
  note: '',
  projectId: null,
  day: start.slice(0, 10),
  start: Date.parse(start),
  end: Date.parse(end),
  duration: Date.parse(end) - Date.parse(start),
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
});

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  await seed(request, {
    upsertEntries: [
      entry('a', 'Planning', '2026-12-01T08:00:00Z', '2026-12-01T10:00:00Z'),
      entry('b', 'Review', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'),
      entry('c', 'Support', '2026-12-02T09:00:00Z', '2026-12-02T10:00:00Z'),
    ],
    upsertNotes: [
      { id: 'n', text: 'Offsite', days: ['2026-12-01'], time: null, createdAt: 0, updatedAt: 0 },
    ],
  });
});

test('right-click an entry in the week view: a tiny menu with Delete, undo from the toast', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  const block = page.locator('.tg-event', { hasText: 'Planning' });
  await block.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText(['Delete entry', 'Lock entry']);
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await expect(block).toHaveClass(/menu-target/);

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0); // right-click never opens the editor

  await block.click({ button: 'right' });
  await page.keyboard.press('Enter');
  await expect(block).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
  await expect(block).toHaveCount(1);

  await page.locator('.tg-lane .note-chip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
  await expect(page.locator('.tg-lane')).toHaveCount(0);

  await settled(page);
  const snap = await snapshot(request);
  expect(snap.entries.map((e) => e.id).sort()).toEqual(['a', 'b', 'c']);
  expect(snap.notes).toEqual([]);
});

test('right-click in the month view and the day panel', async ({ page, request }) => {
  await open(page, 'month');
  await page.locator('.mv-chip', { hasText: 'Support' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete entry' }).click();
  await expect(page.locator('.mv-chip', { hasText: 'Support' })).toHaveCount(0);

  await page.locator('.mv-cell[data-day="2026-12-01"] .mv-daynum').click();
  await page.locator('.day-entry', { hasText: 'Review' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete entry' }).click();
  await expect(page.locator('.day-entry', { hasText: 'Review' })).toHaveCount(0);

  await settled(page);
  expect((await snapshot(request)).entries.map((e) => e.id)).toEqual(['a']);
});

test('right-click table rows deletes the row, or every selected row', async ({ page, request }) => {
  await open(page, 'table');
  const cell = (row: number) => page.locator(`.tv-row[data-row="${row}"] [data-col="description"]`);
  await cell(0).click();
  await cell(1).click({ modifiers: ['Shift'] });
  await cell(1).click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText([
    'Delete 2 entries',
    'Lock 2 entries',
    'Edit 2 entries…',
  ]);
  await page.keyboard.press('Escape');

  // Outside the selection: only that row.
  await cell(2).click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText(['Delete entry', 'Lock entry']);
  await page.getByRole('menuitem').first().click();
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(2);

  await cell(0).click();
  await cell(1).click({ modifiers: ['Shift'] });
  await cell(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete 2 entries' }).click();
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(0);

  await settled(page);
  expect((await snapshot(request)).entries).toEqual([]);
});

test('Ctrl + drag selects several entries with a marquee and offers to delete them', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  const planning = page.locator('.tg-event', { hasText: 'Planning' });
  const review = page.locator('.tg-event', { hasText: 'Review' });
  const a = (await planning.boundingBox())!;
  const b = (await review.boundingBox())!;

  await page.keyboard.down('Control');
  await page.mouse.move(a.x + 4, a.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 4, b.y + b.height - 4, { steps: 8 });
  await expect(page.locator('.marquee')).toBeVisible();
  await expect(planning).toHaveClass(/menu-target/);
  await expect(review).toHaveClass(/menu-target/);
  await page.mouse.up();
  await page.keyboard.up('Control');

  await expect(page.locator('.marquee')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0); // no track dialog from the drag
  await expect(page.getByRole('menuitem')).toHaveText([
    'Delete 2 entries',
    'Lock 2 entries',
    'Edit 2 entries…',
  ]);
  await page.keyboard.press('Enter');
  await expect(planning).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect(page.getByTestId('toast').first()).toContainText('2 entries deleted');

  // Ctrl-click without dragging (a Mac secondary click) opens the menu for that entry.
  const support = page.locator('.tg-event', { hasText: 'Support' });
  await support.click({ modifiers: ['Control'] });
  await expect(page.getByRole('menuitem')).toHaveText(['Delete entry', 'Lock entry']);
  await page.keyboard.press('Escape');

  await settled(page);
  expect((await snapshot(request)).entries.map((e) => e.id)).toEqual(['c']);
});

test('Ctrl + drag in the month view', async ({ page }) => {
  await open(page, 'month');
  const from = (await page.locator('.mv-cell[data-day="2026-12-01"]').boundingBox())!;
  const to = (await page.locator('.mv-cell[data-day="2026-12-02"]').boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.move(from.x + 4, from.y + 4);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width - 4, to.y + to.height - 4, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.getByRole('menuitem')).toHaveText([
    'Delete 3 entries and 1 note',
    'Lock 3 entries',
    'Edit 3 entries…',
  ]);
  await page.getByRole('menuitem').first().click();
  await expect(page.locator('.mv-chip')).toHaveCount(0);
  await expect(page.locator('.mv-cell .note-chip')).toHaveCount(0);
  await expect(page.getByTestId('toast').first()).toContainText('3 entries and 1 note deleted');
  await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).first().click();
  await expect(page.locator('.mv-chip')).toHaveCount(3);
  await expect(page.locator('.mv-cell .note-chip')).toHaveCount(1);
});

test('the marquee picks notes too, from the notes row into the grid', async ({ page, request }) => {
  await open(page, 'week');
  const note = page.locator('.tg-lane .note-chip');
  const planning = page.locator('.tg-event', { hasText: 'Planning' });
  const n = (await note.boundingBox())!;
  const p = (await planning.boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.move(n.x + 6, n.y + 4);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width - 6, p.y + p.height - 6, { steps: 8 });
  await expect(note).toHaveClass(/menu-target/);
  await expect(planning).toHaveClass(/menu-target/);
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.getByRole('menuitem')).toHaveText(['Delete 1 entry and 1 note', 'Lock entry']);
  await page.keyboard.press('Escape');

  // Ctrl-click on a note picks just that note.
  await note.click({ modifiers: ['Control'] });
  await expect(page.getByRole('menuitem')).toHaveText(['Delete note']);
  await page.keyboard.press('Enter');
  await expect(note).toHaveCount(0);
  await settled(page);
  expect((await snapshot(request)).notes).toEqual([]);
});

test('dragging across days never selects text', async ({ page }) => {
  await open(page, 'month');
  const from = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const to = (await page.locator('.mv-cell[data-day="2026-12-23"]').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + 12, { steps: 10 });
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
  await page.mouse.up();
  await page.keyboard.press('Escape');

  await page.keyboard.press('2');
  const head = (await page.locator('.tg-dayhead').first().boundingBox())!;
  const last = (await page.locator('.tg-dayhead').last().boundingBox())!;
  await page.mouse.move(head.x + 5, head.y + 10);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width - 5, last.y + 60, { steps: 10 });
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
  await page.mouse.up();
});
