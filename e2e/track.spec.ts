import { expect, type Page, test } from '@playwright/test';
import type { Entry } from '../shared/types.ts';
import { open, resetDb, seed, settled, snapshot } from './helpers.ts';

const noRate = { rate: null, currency: 'NOK', archived: false, createdAt: 0 };

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  await seed(request, {
    upsertProjects: [
      { id: 'huma', name: 'Huma', color: '#5e6ad2', ...noRate },
      { id: 'acme', name: 'Acme redesign', color: '#26b5ce', ...noRate },
    ],
  });
});

const HOUR = 3_600_000;
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
const byStart = (entries: Entry[]) => [...entries].sort((a, b) => a.start! - b.start!);
const byDay = (entries: Entry[]) => [...entries].sort((a, b) => a.day.localeCompare(b.day));
const dialog = (page: Page) => page.getByRole('dialog');

test('tap a day header, type "Huma 6.5 …", then just "8" — the dialog remembers the rest', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByLabel('Quick entry')).toHaveAttribute('placeholder', '8 hours');
  await expect(dialog(page).getByTestId('slot')).toHaveCount(1);

  await page.keyboard.type('Huma 6.5 Design review');
  // The pills confirm what was understood.
  await expect(dialog(page).getByTestId('pill-project')).toContainText('Huma');
  await expect(dialog(page).getByTestId('pill-project')).toHaveAttribute('data-parsed', 'true');
  await expect(dialog(page).getByTestId('pill-duration')).toContainText('6h 30m');
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Design review');
  await expect(dialog(page).locator('mark.tok-project')).toHaveText('Huma');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();

  await page.locator('.tg-dayhead[data-day="2026-12-04"]').click();
  await expect(dialog(page).getByTestId('pill-project')).toContainText('Huma');
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Design review');
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('.tg-dayhead[data-day="2026-12-04"]')).toContainText('8:00');

  await settled(page);
  const [thu, fri] = byDay((await snapshot(request)).entries);
  // Tracked as hours on the day — no time of day is invented.
  expect(thu).toMatchObject({ projectId: 'huma', description: 'Design review', day: '2026-12-03' });
  expect([thu.start, thu.end, thu.duration / HOUR]).toEqual([null, null, 6.5]);
  expect(fri).toMatchObject({ projectId: 'huma', description: 'Design review', day: '2026-12-04' });
  expect([fri.start, fri.duration / HOUR]).toEqual([null, 8]);
  await expect(page.locator('.tg-lane .lane-chip')).toHaveCount(2);
  await expect(page.locator('.tg-event')).toHaveCount(0);
});

test('the dialog asks for a duration instead of saving nothing', async ({ page, request }) => {
  await open(page, 'week');
  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText('How long? Type a duration')).toBeVisible();
  await page.keyboard.type('2h 15m');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await settled(page);
  const [entry] = (await snapshot(request)).entries;
  expect([entry.start, entry.duration / HOUR]).toEqual([null, 2.25]);
});

test('drag 9–17 across three days in the week view', async ({ page, request }) => {
  await open(page, 'week');
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const col = grid.width / 7;
  await page.mouse.move(grid.x + col * 0.5, grid.y + 9 * 56 + 2);
  await page.mouse.down();
  await page.mouse.move(grid.x + col * 2.5, grid.y + 17 * 56, { steps: 8 });
  await expect(page.locator('.tg-preview')).toHaveCount(3);
  await page.mouse.up();

  const slots = dialog(page).getByTestId('slot');
  await expect(slots).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(slots.nth(i).locator('[data-col="start"]')).toHaveText('09:00');
    await expect(slots.nth(i).locator('[data-col="end"]')).toHaveText('17:00');
  }
  await expect(dialog(page).getByTestId('pill-duration')).toContainText('8h');
  await page.keyboard.type('Acme onsite');
  await expect(dialog(page).getByRole('button', { name: /Create 3 entries/ })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByTestId('toast').first()).toContainText('Tracked 24:00 on 3 days');

  await settled(page);
  const entries = byStart((await snapshot(request)).entries);
  expect(entries.map((e) => [iso(e.start), iso(e.end), e.projectId, e.description])).toEqual([
    ['2026-11-30T08:00:00.000Z', '2026-11-30T16:00:00.000Z', 'acme', 'onsite'],
    ['2026-12-01T08:00:00.000Z', '2026-12-01T16:00:00.000Z', 'acme', 'onsite'],
    ['2026-12-02T08:00:00.000Z', '2026-12-02T16:00:00.000Z', 'acme', 'onsite'],
  ]);
});

test('pressing, dragging and clicking all snap to the nearest 15-minute line', async ({ page }) => {
  await open(page, 'week');
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const x = grid.x + grid.width / 14; // Monday
  const y = (h: number, m = 0) => grid.y + ((h * 60 + m) / 60) * 56;
  const slot = dialog(page).getByTestId('slot');
  const expectRange = async (start: string, end: string) => {
    await expect(slot.locator('[data-col="start"]')).toHaveText(start);
    await expect(slot.locator('[data-col="end"]')).toHaveText(end);
    await page.keyboard.press('Escape');
  };
  const drag = async (from: number, to: number) => {
    await page.mouse.move(x, from);
    await page.mouse.down();
    await page.mouse.move(x, to, { steps: 6 });
    await page.mouse.up();
  };

  // The preview starts at 09:00 the moment it's pressed just above 09:00.
  await page.mouse.move(x, y(9) - 3);
  await page.mouse.down();
  await expect(page.locator('.tg-preview')).toHaveText('09:00 – 10:00');
  await page.mouse.move(x, y(10) + 3, { steps: 6 });
  await page.mouse.up();
  await expectRange('09:00', '10:00');
  await drag(y(9) + 3, y(10) - 3); // …or just below
  await expectRange('09:00', '10:00');
  await drag(y(10) + 3, y(9) - 3); // upwards
  await expectRange('09:00', '10:00');

  await page.mouse.click(x, y(9) - 3); // a click just above 09:00
  await expectRange('09:00', '10:00');
  await page.mouse.click(x, y(8, 50)); // nearer 08:45
  await expectRange('08:45', '09:45');
});

test('drag across day headers, then type a range that applies to every day', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  const from = (await page.locator('.tg-dayhead[data-day="2026-12-01"]').boundingBox())!;
  const to = (await page.locator('.tg-dayhead[data-day="2026-12-02"]').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 5 });
  await page.mouse.up();
  await expect(dialog(page).getByTestId('slot')).toHaveCount(2);
  await page.keyboard.type('8-12 planning');
  await expect(dialog(page).getByTestId('slot').first().locator('[data-col="start"]')).toHaveText(
    '08:00',
  );
  await page.keyboard.press('Enter');
  await settled(page);
  const entries = byStart((await snapshot(request)).entries);
  expect(entries.map((e) => [iso(e.start), e.duration / HOUR])).toEqual([
    ['2026-12-01T07:00:00.000Z', 4],
    ['2026-12-02T07:00:00.000Z', 4],
  ]);
});

test('drag across days in the month view and track 8 hours on each', async ({ page, request }) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-15"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-17"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 8 });
  await expect(page.locator('.mv-cell.selected')).toHaveCount(3);
  await page.mouse.up();

  await expect(dialog(page).getByTestId('slot')).toHaveCount(3);
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await expect(page.locator('.mv-cell[data-day="2026-12-16"] .mv-cell-total')).toHaveText('8:00');
  await settled(page);
  const entries = (await snapshot(request)).entries;
  expect(entries).toHaveLength(3);
  expect(entries.every((e) => e.start === null && e.duration === 8 * HOUR)).toBe(true);
});

test('private notes on days, several days and single entries', async ({ page, request }) => {
  await open(page, 'week');

  // Typing "Note:" switches the dialog to a private note for the tapped day.
  await page.locator('.tg-dayhead[data-day="2026-12-01"]').click();
  await page.keyboard.type('Note: Offsite in Oslo');
  await expect(dialog(page).getByRole('textbox', { name: 'Private note' })).toHaveValue(
    'Offsite in Oslo',
  );
  await expect(dialog(page).getByRole('button', { name: 'Private note' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('.tg-lane .note-chip')).toHaveText('Offsite in Oslo');

  // The "Private note" button on a two-day selection.
  const from = (await page.locator('.tg-dayhead[data-day="2026-12-03"]').boundingBox())!;
  const to = (await page.locator('.tg-dayhead[data-day="2026-12-04"]').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 5 });
  await page.mouse.up();
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await page.keyboard.type('Conference');
  await dialog(page)
    .getByRole('button', { name: /Create note/ })
    .click();
  await expect(page.locator('.tg-lane .note-chip', { hasText: 'Conference' })).toHaveCount(2);

  // A note on one entry.
  await page.locator('.tg-dayhead[data-day="2026-12-02"]').click();
  await page.keyboard.type('Huma 3 review');
  await page.keyboard.press('Enter');
  await page.locator('.lane-chip', { hasText: 'review' }).click();
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await expect(dialog(page).getByRole('button', { name: 'This entry' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.type('Ask about budget');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(
    page.locator('.lane-chip', { hasText: 'review' }).locator('.note-icon'),
  ).toBeVisible();

  // Edit and delete a day note.
  await page.locator('.tg-lane .note-chip', { hasText: 'Offsite' }).click();
  await page.getByRole('textbox', { name: 'Private note' }).fill('Offsite in Bergen');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('.tg-lane .note-chip').first()).toHaveText('Offsite in Bergen');

  await settled(page);
  const snap = await snapshot(request);
  expect(snap.notes.map((n) => [n.text, n.days])).toEqual([
    ['Offsite in Bergen', ['2026-12-01']],
    ['Conference', ['2026-12-03', '2026-12-04']],
  ]);
  expect(snap.entries[0]).toMatchObject({ description: 'review', note: 'Ask about budget' });

  await page.locator('.tg-lane .note-chip', { hasText: 'Bergen' }).click();
  await dialog(page).getByRole('button', { name: 'Delete note' }).click();
  await expect(page.locator('.tg-lane .note-chip', { hasText: 'Bergen' })).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).last().click();
  await expect(page.locator('.tg-lane .note-chip', { hasText: 'Bergen' })).toHaveCount(1);
});

test('"Private note" keeps what was typed; Enter saves, Shift+Enter adds a line', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  await page.locator('.tg-dayhead[data-day="2026-12-01"]').click();
  await page.keyboard.type('Christmas party prep');
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  const note = dialog(page).getByRole('textbox', { name: 'Private note' });
  await expect(note).toHaveValue('Christmas party prep');
  await expect(note).toBeFocused();

  // Switching back hands the text back to the quick entry, and forth again.
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await expect(page.getByLabel('Quick entry')).toHaveValue('Christmas party prep');
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await expect(note).toHaveValue('Christmas party prep');

  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Out of office from 14');
  await expect(note).toHaveValue('Christmas party prep\nOut of office from 14');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();

  await settled(page);
  const [saved] = (await snapshot(request)).notes;
  expect(saved).toMatchObject({
    text: 'Christmas party prep\nOut of office from 14',
    days: ['2026-12-01'],
  });
  expect((await snapshot(request)).entries).toHaveLength(0);
});

test('month view selection is a rectangle: Mon–Tue over three weeks, no weekends', async ({
  page,
  request,
}) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-22"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 10 });
  await expect(page.locator('.mv-cell.selected')).toHaveCount(6);
  await page.mouse.up();

  await expect(dialog(page).getByTestId('slot')).toHaveCount(6);
  await page.keyboard.type('Huma 4');
  await page.keyboard.press('Enter');
  await settled(page);
  const days = (await snapshot(request)).entries.map((e) => e.day).sort();
  expect(days).toEqual([
    '2026-12-07',
    '2026-12-08',
    '2026-12-14',
    '2026-12-15',
    '2026-12-21',
    '2026-12-22',
  ]);
});

test('projects are switched on and off in the sidebar; with only one on, new time goes there — and hidden entries are explained', async ({
  page,
}) => {
  await open(page, 'week');
  // ⌥-click: only Acme.
  await page.locator('[data-project-row="acme"]').click({ modifiers: ['Alt'] });
  await expect(page.locator('[data-project-row="acme"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-project-row="huma"]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('filter-chip')).toHaveCount(0); // the sidebar says it; no chip

  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await expect(dialog(page).getByTestId('pill-project')).toContainText('Acme redesign');

  // Explicitly another project → the entry won't show while that project is off.
  await page.keyboard.type('Huma 2 review');
  await page.keyboard.press('Enter');
  await expect(page.locator('.flying-card')).toHaveCount(1);
  await expect(page.locator('.flying-card')).toContainText('review');
  await expect(page.locator('[data-project-row="huma"]')).toHaveClass(/receive/);
  const notice = page.getByTestId('toast').filter({ hasText: 'switched off' });
  await expect(notice).toContainText('Entry in Huma — hidden: Huma is switched off in the sidebar');
  await expect(page.locator('.lane-chip', { hasText: 'review' })).toHaveCount(0);

  await notice.getByRole('button', { name: 'Show Huma' }).click();
  await expect(page.locator('[data-project-row="huma"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.lane-chip', { hasText: 'review' })).toHaveCount(1);

  // A plain click switches one off and on again.
  await page.locator('[data-project-row="huma"]').click();
  await expect(page.locator('.lane-chip', { hasText: 'review' })).toHaveCount(0);
  await page.locator('[data-project-row="huma"]').click();
  await expect(page.locator('.lane-chip', { hasText: 'review' })).toHaveCount(1);
});

test('"No project" is in the sidebar to switch on and off like a project, even with no such time', async ({
  page,
}) => {
  await open(page, 'week');
  const none = page.locator('[data-project-row=""]');
  await expect(none).toHaveAccessibleName('No project');
  await expect(none).toHaveAttribute('aria-checked', 'true');
  await expect(none).toContainText('0:00');

  // Time without a project goes away with it, and comes back.
  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await page.keyboard.type('2 loose ends');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lane-chip', { hasText: 'loose ends' })).toHaveCount(1);
  await expect(none).toContainText('2:00');
  await none.click();
  await expect(none).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.lane-chip', { hasText: 'loose ends' })).toHaveCount(0);
  await page.reload();
  await expect(none).toHaveAttribute('aria-checked', 'false');
  await none.click();
  await expect(page.locator('.lane-chip', { hasText: 'loose ends' })).toHaveCount(1);

  // ⌥-click: only time without a project.
  await none.click({ modifiers: ['Alt'] });
  await expect(page.locator('[data-project-row="acme"]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('[data-project-row="huma"]')).toHaveAttribute('aria-checked', 'false');
  await expect(none).toHaveAttribute('aria-checked', 'true');
});

test('editing an entry without a time keeps it untimed — or gives it times from its hours', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await page.keyboard.type('Huma 3 planning');
  await page.keyboard.press('Enter');

  await page.locator('.lane-chip', { hasText: 'planning' }).click();
  await expect(dialog(page).locator('.crumb')).toHaveText('Time entry'); // not a running timer
  await expect(dialog(page).getByRole('button', { name: /Continue/ })).toHaveCount(0); // no timers
  await expect(dialog(page).getByTestId('pill-duration')).toContainText('3h');
  await dialog(page).locator('[data-testid="slot"] [data-col="start"]').dblclick();
  await page.keyboard.type('13');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('.tg-event', { hasText: 'planning' })).toContainText('13:00 – 16:00');

  await settled(page);
  const [entry] = (await snapshot(request)).entries;
  expect([iso(entry.start), iso(entry.end), entry.duration / HOUR]).toEqual([
    '2026-12-03T12:00:00.000Z',
    '2026-12-03T15:00:00.000Z',
    3,
  ]);
});

test('the days in the dialog are a small spreadsheet: select, type to fill, clear, paste', async ({
  page,
  request,
}) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-10"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 8 });
  await page.mouse.up();
  const grid = dialog(page).getByTestId('slot-grid');
  const cell = (row: number, col: string) =>
    grid.getByTestId('slot').nth(row).locator(`[data-col="${col}"]`);
  await expect(grid.getByTestId('slot')).toHaveCount(4);

  // Typed in the quick input: every day shows it (accent), until edited by hand.
  await page.keyboard.type('Huma 8');
  await expect(cell(2, 'duration')).toHaveText('8:00');
  await expect(cell(2, 'duration')).toHaveClass(/typed/);

  // Select the Start cells of all four days and type once → all get a start; the end follows.
  await cell(0, 'start').click();
  await cell(3, 'start').click({ modifiers: ['Shift'] });
  await page.keyboard.type('9');
  await expect(cell(1, 'start')).toHaveText('9'); // live preview in every selected cell
  await page.keyboard.press('Enter');
  for (const row of [0, 1, 2, 3]) {
    await expect(cell(row, 'start')).toHaveText('09:00');
    await expect(cell(row, 'end')).toHaveText('17:00');
  }
  await expect(page.getByLabel('Quick entry')).toHaveValue(/^Huma\s*$/); // the 8 moved into the rows

  // One day shorter: edit a single duration cell.
  await cell(3, 'duration').dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await expect(cell(3, 'end')).toHaveText('13:00');

  // Clear the times of the first two days → they become hours-only.
  await cell(0, 'start').click();
  await cell(1, 'end').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Backspace');
  await expect(cell(0, 'start')).toHaveText('');
  await expect(cell(0, 'duration')).toHaveText('8:00');

  // Paste a column of durations over the first two days.
  await cell(0, 'duration').click();
  await page.evaluate(() => navigator.clipboard.writeText('6\n7,5'));
  await page.keyboard.press('ControlOrMeta+V');
  await expect(cell(0, 'duration')).toHaveText('6:00');
  await expect(cell(1, 'duration')).toHaveText('7:30');

  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(dialog(page)).toBeHidden();
  await settled(page);
  const entries = byDay((await snapshot(request)).entries);
  expect(entries.map((e) => [e.day, e.start === null, e.duration / HOUR])).toEqual([
    ['2026-12-07', true, 6],
    ['2026-12-08', true, 7.5],
    ['2026-12-09', false, 8],
    ['2026-12-10', false, 4],
  ]);
  expect(entries.every((e) => e.projectId === 'huma')).toBe(true);
});

test('N and C act on the day under the pointer', async ({ page }) => {
  await open(page, 'month');
  await page.locator('.mv-cell[data-day="2026-12-17"]').hover();
  await page.keyboard.press('n');
  await expect(dialog(page).locator('.crumb')).toHaveText('Private note');
  await expect(dialog(page).getByTestId('note-day')).toHaveCount(1);
  await expect(dialog(page).getByTestId('note-day')).toContainText('17 Dec');
  await page.keyboard.press('Escape');

  await page.keyboard.press('2'); // week view: a day column
  const thursday = page.locator('.tg-day[data-day="2026-12-03"]');
  const box = (await thursday.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 700);
  await page.keyboard.press('c');
  await expect(dialog(page).getByTestId('slot')).toHaveAttribute('data-day', '2026-12-03');
  await page.keyboard.press('Escape');

  // Over a header too, and in the day view.
  await page.locator('.tg-dayhead[data-day="2026-12-05"]').hover();
  await page.keyboard.press('n');
  await expect(dialog(page).getByTestId('note-day')).toContainText('5 Dec');
  await page.keyboard.press('Escape');

  // Not over a day → today, as before.
  await page.locator('.sidebar').hover();
  await page.keyboard.press('n');
  await expect(dialog(page).getByTestId('note-day')).toContainText('2 Dec');
});

test('what the dialog would save is drawn behind it, and follows what you fill in', async ({
  page,
}) => {
  await open(page, 'week');
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const col = grid.width / 7;
  const y = (h: number) => grid.y + h * 56;
  await page.mouse.move(grid.x + col * 0.5, y(9));
  await page.mouse.down();
  await page.mouse.move(grid.x + col * 0.5, y(11), { steps: 6 });
  await page.mouse.up();

  // The range stays in view behind the dialog — which opens beside it, not on top of it.
  const draft = page.getByTestId('draft-block');
  await expect(draft).toHaveCount(1);
  await expect(draft).toContainText('09:00 – 11:00');
  await expect(draft).toContainText('New entry');
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThan(grid.x + col);

  // It follows the quick input and the days grid.
  await page.keyboard.type('Acme planning');
  await expect(draft).toContainText('planning');
  const slots = dialog(page).getByTestId('slot');
  await slots.first().locator('[data-col="end"]').click();
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(draft).toContainText('09:00 – 12:00');
  await dialog(page).getByRole('button', { name: 'Add day' }).click();
  await expect(draft).toHaveCount(2);
  await expect(
    page.locator('.tg-day[data-day="2026-12-01"] [data-testid="draft-block"]'),
  ).toHaveCount(1);

  // Gone when the dialog closes.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(draft).toHaveCount(0);
});

test('the month view keeps the picked days and shows the hours going into them', async ({
  page,
}) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-08"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 6 });
  await page.mouse.up();
  const chips = page.getByTestId('draft-chip');
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toContainText('–'); // how long? not yet
  await expect(page.locator('.mv-cell[data-day="2026-12-07"]')).toHaveClass(/selected/);
  await page.keyboard.type('7.5 Workshop');
  await expect(chips.first()).toHaveText(/Workshop\s*7:30/);

  // Note mode previews a note on those days instead.
  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await expect(page.getByTestId('draft-note')).toHaveCount(2);
  await expect(chips).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('draft-note')).toHaveCount(0);
});

test('editing an entry’s time moves it in the background before saving', async ({
  page,
  request,
}) => {
  await seed(request, {
    upsertEntries: [
      {
        id: 'e1',
        description: 'Review',
        note: '',
        projectId: 'acme',
        day: '2026-12-01',
        start: Date.parse('2026-12-01T10:00:00+01:00'),
        end: Date.parse('2026-12-01T11:00:00+01:00'),
        duration: 3_600_000,
        billable: false,
        locked: false,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  });
  await open(page, 'week');
  const entry = page.locator('.view [data-entry-id="e1"]');
  await entry.click();
  await expect(page.getByTestId('draft-block')).toHaveCount(0); // just opened: nothing moves yet
  const slot = dialog(page).getByTestId('slot');
  await slot.locator('[data-col="start"]').click();
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await expect(entry).toHaveCount(0); // hidden while its new place is previewed
  await expect(page.getByTestId('draft-block')).toHaveCount(1);
  await expect(page.getByTestId('draft-block')).toContainText('09:00 – 11:00');
  await expect(page.getByTestId('draft-block')).toContainText('Review');
  await page.keyboard.press('Escape');
  await expect(entry).toBeVisible();
});

test('a private note at a time of day: drag a range, make it a note, it stays at that time', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const tuesday = grid.x + (grid.width / 7) * 1.5;
  await page.mouse.move(tuesday, grid.y + 10 * 56);
  await page.mouse.down();
  await page.mouse.move(tuesday, grid.y + 11.5 * 56, { steps: 6 });
  await page.mouse.up();

  await dialog(page).getByRole('button', { name: 'Private note' }).click();
  await expect(dialog(page).getByTestId('note-time')).toHaveValue('10:00–11:30');
  await page.keyboard.type('Dentist');
  // Drawn at its time behind the dialog while you write it…
  await expect(
    page.locator('.tg-day[data-day="2026-12-01"] [data-testid="draft-note"]'),
  ).toContainText('10:00 – 11:30');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);

  // …and saved there: in the hour grid, not the day's lane.
  const note = page.locator('.tg-day[data-day="2026-12-01"] .tg-note');
  await expect(note).toContainText('Dentist');
  await expect(note).toContainText('10:00 – 11:30');
  await expect(page.getByTestId('day-lane').locator('.note-chip')).toHaveCount(0);
  await settled(page);
  expect((await snapshot(request)).notes).toMatchObject([
    { text: 'Dentist', days: ['2026-12-01'], time: { start: 600, end: 690 } },
  ]);

  // The month view shows its time.
  await page.keyboard.press('1');
  await expect(page.locator('.mv-cell[data-day="2026-12-01"] .note-chip')).toHaveText(
    /10:00\s*Dentist/,
  );

  // Open it, make it a note for the whole day: it moves to the lane.
  await page.keyboard.press('2');
  await note.click();
  await expect(dialog(page).getByTestId('note-time')).toHaveValue('10:00–11:30');
  await dialog(page).getByRole('button', { name: 'All day' }).click();
  await expect(dialog(page).getByTestId('note-time')).toHaveValue('');
  await dialog(page).getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByTestId('day-lane').locator('.note-chip')).toContainText('Dentist');
  await expect(page.locator('.tg-note')).toHaveCount(0);
  await settled(page);
  expect((await snapshot(request)).notes[0].time).toBeNull();
});
