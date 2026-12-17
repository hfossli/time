import { expect, type Page, test } from '@playwright/test';
import type { Entry } from '../shared/types.ts';
import { open, pasteText, resetDb, seed, settled, snapshot } from './helpers.ts';

const HOUR = 3_600_000;
const entry = (id: string, day: string, from: string, to: string, locked = false): Entry => ({
  id,
  description: id,
  note: '',
  projectId: null,
  day,
  start: Date.parse(`${day}T${from}:00+01:00`),
  end: Date.parse(`${day}T${to}:00+01:00`),
  duration: Date.parse(`${day}T${to}:00+01:00`) - Date.parse(`${day}T${from}:00+01:00`),
  billable: false,
  locked,
  createdAt: 0,
  updatedAt: 0,
});

test.beforeEach(async ({ request }) => resetDb(request));

const cell = (page: Page, row: number, col: string) =>
  page.locator(`.tv-row[data-row="${row}"] [data-col="${col}"]`);

test('lock rows in the table like Billable; unlocking several asks first', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(
    page,
    '01.12.2026\t\t\t1\t\tOne\n02.12.2026\t\t\t2\t\tTwo\n03.12.2026\t\t\t3\t\tThree',
  );
  const box = (row: number) => cell(page, row, 'locked').getByRole('checkbox');

  await cell(page, 0, 'locked').click({ position: { x: 6, y: 6 } });
  await cell(page, 2, 'locked').click({ modifiers: ['Shift'], position: { x: 6, y: 6 } });
  await page.keyboard.press(' ');
  for (const row of [0, 1, 2]) await expect(box(row)).toHaveAttribute('aria-checked', 'true');

  // Locked rows can't be edited, cleared or deleted.
  await cell(page, 1, 'description').click();
  await page.keyboard.type('x');
  await expect(page.getByTestId('toast').last()).toContainText('locked');
  await expect(cell(page, 1, 'description')).toHaveText('Two');
  await page.keyboard.press('ControlOrMeta+Backspace');
  await expect(page.getByTestId('toast').last()).toContainText('locked — kept');
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(3);

  // Unlocking all three needs a confirmation: cancel keeps them locked.
  await cell(page, 0, 'locked').click({ position: { x: 6, y: 6 } });
  await cell(page, 2, 'locked').click({ modifiers: ['Shift'], position: { x: 6, y: 6 } });
  await page.keyboard.press(' ');
  const confirm = page.getByRole('dialog', { name: 'Unlock 3 entries?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(box(1)).toHaveAttribute('aria-checked', 'true');

  await page.getByTestId('table').focus();
  await page.keyboard.press('Enter');
  await confirm.getByRole('button', { name: 'Unlock 3 entries' }).click();
  for (const row of [0, 1, 2]) await expect(box(row)).toHaveAttribute('aria-checked', 'false');

  // Unlocking a single entry doesn't ask.
  await box(0).click();
  await box(0).click();
  await expect(box(0)).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await settled(page);
  expect((await snapshot(request)).entries.every((e) => !e.locked)).toBe(true);
});

test('locked entries in the calendar: no dragging, read-only dialog, lock from the menu', async ({
  page,
  request,
}) => {
  await seed(request, {
    upsertEntries: [
      entry('invoiced', '2026-12-01', '09:00', '11:00', true),
      entry('free', '2026-12-02', '09:00', '10:00'),
    ],
  });
  await open(page, 'week');
  const block = page.locator('.tg-event', { hasText: 'invoiced' });
  await expect(block.locator('.lock-icon')).toBeVisible();

  // Dragging does nothing.
  const b = (await block.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 120, { steps: 6 });
  await page.mouse.up();
  await expect(block).toContainText('09:00 – 11:00');

  // The click opened it read-only.
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Quick entry')).toBeDisabled();
  await expect(dialog.getByTestId('pill-project')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Delete entry' })).toHaveCount(0);
  await expect(dialog.getByTestId('pill-locked')).toHaveAttribute('aria-pressed', 'true');
  // Switching the lock off makes it editable.
  await dialog.getByTestId('pill-locked').click();
  await expect(dialog.getByLabel('Quick entry')).toBeEnabled();
  await page.keyboard.press('Escape');

  // Quick menu: locked → Unlock + a disabled Delete; unlocked → Lock + Delete.
  await block.click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText(['Delete — locked', 'Unlock entry']);
  await expect(page.getByRole('menuitem', { name: 'Delete — locked' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('.tg-event', { hasText: 'free' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock entry' }).click();
  await expect(page.locator('.tg-event', { hasText: 'free' }).locator('.lock-icon')).toBeVisible();

  // Marquee over both locked entries → "Unlock 2 entries" asks first.
  const first = (await block.boundingBox())!;
  const second = (await page.locator('.tg-event', { hasText: 'free' }).boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.move(first.x + 4, first.y + 4);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width - 4, second.y + second.height - 4, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.getByRole('menuitem')).toHaveText([
    'Delete — locked',
    'Unlock 2 entries',
    'Edit 2 entries…',
  ]);
  await page.getByRole('menuitem', { name: 'Unlock 2 entries' }).click();
  await page
    .getByRole('dialog', { name: 'Unlock 2 entries?' })
    .getByRole('button', { name: 'Unlock 2 entries' })
    .click();
  await settled(page);
  expect((await snapshot(request)).entries.every((e) => !e.locked)).toBe(true);
});

test('Shift collects days across weeks; releasing Shift opens the dialog', async ({
  page,
  request,
}) => {
  await open(page, 'month');
  const center = async (day: string) => {
    const r = (await page.locator(`.mv-cell[data-day="${day}"]`).boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height - 15 };
  };
  const drag = async (from: string, to: string) => {
    const a = await center(from);
    const b = await center(to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
  };

  // 1.5 weeks off: Mon–Fri, then Mon–Wed of the next week — weekend skipped.
  await page.keyboard.down('Shift');
  await drag('2026-12-14', '2026-12-18');
  await drag('2026-12-21', '2026-12-23');
  await expect(page.getByTestId('pick-hint')).toContainText('8 days selected');
  await expect(page.locator('.mv-cell.selected')).toHaveCount(8);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.up('Shift');

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('slot')).toHaveCount(8);
  await page.keyboard.type('7.5 Vacation');
  await page.keyboard.press('Enter');
  await settled(page);
  const days = (await snapshot(request)).entries.map((e) => e.day).sort();
  expect(days).toEqual([
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-21',
    '2026-12-22',
    '2026-12-23',
  ]);
  expect((await snapshot(request)).entries.every((e) => e.duration === 7.5 * HOUR)).toBe(true);
});

test('the month selection keeps following the pointer past the grid edges', async ({ page }) => {
  await open(page, 'month');
  const start = (await page.locator('.mv-cell[data-day="2026-12-09"]').boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height - 15);
  await page.mouse.down();
  // Over the week-total column and below the grid: clamps to Sunday of the last week.
  const viewport = page.viewportSize()!;
  await page.mouse.move(viewport.width - 4, viewport.height - 4, { steps: 8 });
  await expect(page.locator('.mv-cell.selected')).toHaveCount(4 * 5);
  await page.mouse.up();
  await expect(page.getByRole('dialog').getByTestId('slot')).toHaveCount(20);
});

test('a locked entry can be edited on purpose and stays locked (TIM-14)', async ({
  page,
  request,
}) => {
  await seed(request, { upsertEntries: [entry('invoiced', '2026-12-01', '09:00', '11:00', true)] });
  await open(page, 'week');
  const block = page.locator('.tg-event', { hasText: 'invoiced' });
  const dialog = page.getByRole('dialog', { name: 'Time entry' });

  // Unlock, edit, lock again, save: the edits are kept and it stays locked.
  await block.click();
  await dialog.getByTestId('pill-locked').click();
  await dialog.getByLabel('Quick entry').fill('10-13 reworked');
  await dialog.getByTestId('pill-locked').click();
  await expect(dialog.getByTestId('pill-locked')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('Quick entry')).toBeEnabled();
  await dialog.getByRole('button', { name: /^Save/ }).click();
  await settled(page);
  let [saved] = (await snapshot(request)).entries;
  expect(saved).toMatchObject({ description: 'reworked', duration: 3 * HOUR, locked: true });

  // Edit… asks first; Escape closes only the question, cancelling keeps it read-only.
  await page.locator('.tg-event', { hasText: 'reworked' }).click();
  await expect(dialog.getByLabel('Quick entry')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Edit…' }).click();
  const ask = page.getByRole('dialog', { name: 'Edit locked entry?' });
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(dialog.getByLabel('Quick entry')).toBeDisabled();

  // Confirming makes it editable while it stays locked.
  await dialog.getByRole('button', { name: 'Edit…' }).click();
  await ask.getByRole('button', { name: 'Edit entry' }).click();
  await expect(dialog.getByLabel('Quick entry')).toBeFocused();
  await expect(dialog.getByTestId('pill-locked')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('finalized');
  await page.keyboard.press('Enter');
  await settled(page);
  [saved] = (await snapshot(request)).entries;
  expect(saved).toMatchObject({ description: 'finalized', duration: 3 * HOUR, locked: true });

  // Undo is just as deliberate.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.tg-event', { hasText: 'reworked' })).toBeVisible();
  await settled(page);
  [saved] = (await snapshot(request)).entries;
  expect(saved).toMatchObject({ description: 'reworked', locked: true });
});

test('several selected entries edited together in the dialog, locked ones after asking', async ({
  page,
  request,
}) => {
  await seed(request, {
    upsertEntries: [
      entry('one', '2026-12-01', '09:00', '10:00'),
      entry('two', '2026-12-02', '09:00', '11:00', true),
      { ...entry('three', '2026-12-03', '13:00', '14:00'), billable: true },
    ],
  });
  await open(page, 'table');
  await cell(page, 0, 'description').click();
  await cell(page, 2, 'description').click({ modifiers: ['Shift'] });
  await cell(page, 1, 'description').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit 3 entries…' }).click();

  const dialog = page.getByRole('dialog', { name: '3 time entries' });
  await expect(dialog.getByTestId('slot')).toHaveCount(3);
  await expect(dialog.getByTestId('pill-description')).toHaveText('Mixed descriptions');
  await expect(dialog.getByTestId('pill-billable')).toHaveText('Mixed billable');
  await expect(dialog.getByTestId('pill-locked')).toHaveText('Some locked');
  // One is locked: read-only until asked.
  await expect(dialog.getByLabel('Quick entry')).toBeDisabled();
  await expect(dialog).toContainText('1 of these entries is locked.');
  await dialog.getByRole('button', { name: 'Edit…' }).click();
  await page
    .getByRole('dialog', { name: 'Edit 1 locked entry?' })
    .getByRole('button', { name: 'Edit entries' })
    .click();
  await expect(dialog.getByLabel('Quick entry')).toBeFocused();
  await page.keyboard.type('Invoiced work');
  await dialog.getByRole('button', { name: /^Save 3 entries/ }).click();
  await settled(page);

  const byId = new Map((await snapshot(request)).entries.map((e) => [e.id, e]));
  // The description applies to all; each keeps its own times, billable and lock.
  expect(byId.get('one')).toMatchObject({ description: 'Invoiced work', duration: HOUR });
  expect(byId.get('two')).toMatchObject({
    description: 'Invoiced work',
    duration: 2 * HOUR,
    locked: true,
  });
  expect(byId.get('three')).toMatchObject({
    description: 'Invoiced work',
    billable: true,
    locked: false,
  });

  // One undo step for the whole edit.
  await page.getByTestId('table').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(page, 1, 'description')).toHaveText('two');
  await settled(page);
  expect((await snapshot(request)).entries.map((e) => e.description).sort()).toEqual([
    'one',
    'three',
    'two',
  ]);
});
