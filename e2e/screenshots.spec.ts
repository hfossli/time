/**
 * Captures each view with realistic sample data into screenshots/ (see AGENTS.md).
 * Run with `pnpm e2e screenshots`.
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { sampleData } from '../server/sample.ts';
import { type FeedEvent, ics, serveFeed } from './calendarFeed.ts';
import { mailTo, NOW, open, pickPeriod, pickPreset, resetDb, seed } from './helpers.ts';

test.beforeEach(async ({ request }, testInfo) => {
  await resetDb(request);
  if (!/empty|history/.test(testInfo.title)) await seed(request);
});

/** The sample data as it would have been tracked: day by day, then a few edits and a delete. */
async function seedHistory(request: APIRequestContext) {
  const data = sampleData(NOW);
  const post = async (label: string, change: object) =>
    expect((await request.post('/api/change', { data: { ...change, label } })).ok()).toBe(true);
  await post('Create projects', { upsertProjects: data.upsertProjects });
  const days = [...new Set(data.upsertEntries.map((e) => e.day))].sort();
  for (const day of days) {
    const entries = data.upsertEntries.filter((e) => e.day === day);
    await post(`Track ${entries.length} entries`, { upsertEntries: entries });
    const notes = data.upsertNotes.filter((n) => n.days[0] === day);
    if (notes.length) await post('Add note', { upsertNotes: notes });
  }
  const recent = data.upsertEntries.filter((e) => e.day === '2026-12-01');
  await post('Edit entry', { upsertEntries: [{ ...recent[1], description: 'Pairing on auth' }] });
  await post('Delete entry', { deleteEntries: [recent[3].id] });
  await post('Move entry', { upsertEntries: [{ ...recent[2], day: '2026-12-02' }] });
}

async function openChangesAt(page: Page, back: number) {
  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(page.getByTestId('changes-position')).not.toHaveText(/^0 \/ 0$/);
  for (let i = 0; i < back; i++) await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(700); // let the pops land
}

for (const theme of ['dark', 'light', 'pink'] as const) {
  for (const view of ['month', 'week', 'day', 'table'] as const) {
    test(`${view} view (${theme})`, async ({ page }) => {
      await open(page, view, theme);
      if (view === 'table') await page.getByTestId('table').focus();
      await page.waitForTimeout(150);
      await page.screenshot({ path: `screenshots/${view}-${theme}.png`, animations: 'disabled' });
    });
  }
}

test('entry dialog and command menu', async ({ page }) => {
  await open(page, 'week');
  await page.locator('.tg-event').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: 'screenshots/entry-dialog-dark.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('view');
  await page.screenshot({ path: 'screenshots/command-menu-dark.png', animations: 'disabled' });
});

test('table selection with sum', async ({ page }) => {
  await open(page, 'table');
  await page.locator('.tv-row[data-row="2"] [data-col="start"]').click();
  await page.locator('.tv-row[data-row="9"] [data-col="duration"]').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('selection-stats')).toBeVisible();
  await page.screenshot({ path: 'screenshots/table-selection-dark.png', animations: 'disabled' });
});

test('empty table invites pasting', async ({ page }) => {
  await open(page, 'table');
  await page.screenshot({ path: 'screenshots/table-empty-dark.png', animations: 'disabled' });
});

test('track dialog understands quick entry', async ({ page }) => {
  await open(page, 'week');
  await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
  await page.keyboard.type('Northwind API 6.5 rate limiting $');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/track-quick-entry-dark.png', animations: 'disabled' });
});

test('track dialog with several days', async ({ page }) => {
  await open(page, 'week', 'light');
  await page.keyboard.press(']');
  await expect(page.locator('.page-ghost > *')).toHaveCount(0); // let the slide finish
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const col = grid.width / 7;
  await page.mouse.move(grid.x + col * 0.5, grid.y + 9 * 56 + 2);
  await page.mouse.down();
  await page.mouse.move(grid.x + col * 2.5, grid.y + 17 * 56, { steps: 8 });
  await page.screenshot({ path: 'screenshots/week-drag-days-light.png', animations: 'disabled' });
  await page.mouse.up();
  await page.keyboard.type('Acme onsite workshop');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/track-multi-day-light.png', animations: 'disabled' });
});

test('month drag selection and private note mode', async ({ page }) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-15"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-17"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 8 });
  await page.screenshot({ path: 'screenshots/month-drag-select-dark.png', animations: 'disabled' });
  await page.mouse.up();
  await page.keyboard.type('Note: Christmas party prep — out of office from 14');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: 'screenshots/track-private-note-dark.png',
    animations: 'disabled',
  });
});

test('marquee selection and quick menu', async ({ page }) => {
  await open(page, 'week');
  const first = (await page.locator('.tg-day').nth(1).locator('.tg-event').nth(1).boundingBox())!;
  const last = (await page.locator('.tg-day').nth(1).locator('.tg-event').nth(4).boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.move(first.x + 6, first.y + 4);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width - 30, last.y + last.height - 6, { steps: 8 });
  await page.screenshot({ path: 'screenshots/week-marquee-dark.png', animations: 'disabled' });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.screenshot({ path: 'screenshots/week-quick-menu-dark.png', animations: 'disabled' });
});

test('table: dates without times, required duration, fill a selection', async ({ page }) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await page.evaluate(() =>
    navigator.clipboard.writeText('14.12.2026\n15.12.2026\n16.12.2026\n17.12.2026'),
  );
  await page.locator('.tv-row.next [data-col="date"]').click();
  await page.keyboard.press('ControlOrMeta+V');
  const rows = await page.locator('.tv-body .tv-row:not(.tv-ghost)').count();
  await page.locator(`.tv-row[data-row="${rows - 4}"] [data-col="duration"]`).click();
  await page
    .locator(`.tv-row[data-row="${rows - 1}"] [data-col="duration"]`)
    .click({ modifiers: ['Shift'] });
  await page.keyboard.type('7,5');
  await page.screenshot({ path: 'screenshots/table-fill-dark.png', animations: 'disabled' });
});

test('date picker in the table', async ({ page }) => {
  await open(page, 'table');
  await page.locator('.tv-row[data-row="3"] [data-col="date"]').dblclick();
  await expect(page.locator('.date-picker')).toBeVisible();
  await page.screenshot({ path: 'screenshots/table-date-picker-dark.png', animations: 'disabled' });
});

test('month rectangle selection', async ({ page }) => {
  await open(page, 'month', 'light');
  const a = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-22"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 10 });
  await page.screenshot({ path: 'screenshots/month-rectangle-light.png', animations: 'disabled' });
  await page.mouse.up();
});

test('cards glide into the sidebar when new entries go into a hidden project', async ({ page }) => {
  await open(page, 'week');
  await page.locator('[data-project-row="sample-project-1"]').click({ modifiers: ['Alt'] });
  await page.locator('.tg-dayhead[data-day="2026-12-04"]').click();
  await page.keyboard.type('Northwind API 3 rate limits');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(420);
  await page.screenshot({ path: 'screenshots/filter-notice-flight-dark.png' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'screenshots/filter-notice-toast-dark.png' });
});

test('days grid in the track dialog', async ({ page }) => {
  await open(page, 'month');
  const a = (await page.locator('.mv-cell[data-day="2026-12-07"]').boundingBox())!;
  const b = (await page.locator('.mv-cell[data-day="2026-12-23"]').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.type('Acme redesign 7.5 discovery');
  const cell = (row: number, col: string) =>
    page.getByTestId('slot').nth(row).locator(`[data-col="${col}"]`);
  await cell(0, 'start').click();
  await cell(4, 'start').click({ modifiers: ['Shift'] });
  await page.keyboard.type('8:30');
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'screenshots/track-days-grid-dark.png', animations: 'disabled' });
});

test('locked entries and the unlock confirmation', async ({ page }) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await page
    .locator('.tv-row[data-row="0"] [data-col="locked"]')
    .click({ position: { x: 6, y: 6 } });
  await page
    .locator('.tv-row[data-row="5"] [data-col="locked"]')
    .click({ modifiers: ['Shift'], position: { x: 6, y: 6 } });
  await page.keyboard.press(' ');
  await page.screenshot({ path: 'screenshots/table-locked-dark.png', animations: 'disabled' });
  await page.keyboard.press(' ');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: 'screenshots/unlock-confirm-dark.png', animations: 'disabled' });
});

test('editing several selected entries together', async ({ page }) => {
  await open(page, 'table');
  const cell = (row: number) => page.locator(`.tv-row[data-row="${row}"] [data-col="description"]`);
  await cell(0).click();
  await cell(3).click({ modifiers: ['Shift'] });
  await cell(1).click({ button: 'right' });
  await page.screenshot({ path: 'screenshots/edit-several-menu-dark.png', animations: 'disabled' });
  await page.getByRole('menuitem', { name: /^Edit \d+ entries…/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: 'screenshots/edit-several-dark.png', animations: 'disabled' });
});

test('editing a locked entry asks first', async ({ page }) => {
  await open(page, 'week');
  const block = page.locator('.tg-event').first();
  await block.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock entry' }).click();
  await block.click();
  const dialog = page.getByRole('dialog', { name: 'Time entry' });
  await page.screenshot({ path: 'screenshots/track-locked-dark.png', animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Edit…' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit locked entry?' })).toBeVisible();
  await page.screenshot({
    path: 'screenshots/edit-locked-confirm-dark.png',
    animations: 'disabled',
  });
});

test('shift-collecting days in the month view', async ({ page }) => {
  await open(page, 'month', 'light');
  const center = async (day: string) => {
    const r = (await page.locator(`.mv-cell[data-day="${day}"]`).boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height - 15 };
  };
  await page.keyboard.down('Shift');
  for (const [from, to] of [
    ['2026-12-14', '2026-12-18'],
    ['2026-12-21', '2026-12-23'],
  ]) {
    const a = await center(from);
    const b = await center(to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
  }
  await page.screenshot({
    path: 'screenshots/month-shift-collect-light.png',
    animations: 'disabled',
  });
  await page.keyboard.up('Shift');
});

test('month slide mid-animation', async ({ page }) => {
  await open(page, 'month');
  const grid = (await page.getByTestId('month-grid').boundingBox())!;
  await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(90);
  await page.screenshot({ path: 'screenshots/month-slide-dark.png' });
});

test('week slide mid-animation', async ({ page }) => {
  await open(page, 'week', 'light');
  const scroll = (await page.locator('.tg-scroll').boundingBox())!;
  await page.mouse.move(scroll.x + 300, scroll.y + 200);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(90);
  await page.screenshot({ path: 'screenshots/week-slide-light.png' });
});

test('table sorted by a column', async ({ page }) => {
  await open(page, 'table');
  const header = page.locator('.tv-head [data-col="duration"]');
  await header.hover();
  await header.getByRole('button', { name: 'Sort by Duration' }).click();
  await header.getByRole('button', { name: 'Sort by Duration' }).click();
  await page.locator('.tv-head [data-col="project"]').hover();
  await page.screenshot({ path: 'screenshots/table-sorted-dark.png', animations: 'disabled' });
});

test('table opens at the end, with blank rows to type or paste into', async ({ page }) => {
  await open(page, 'table');
  await page.getByTestId('range-title').click();
  await page.getByRole('dialog').getByRole('button', { name: 'All time' }).click();
  await page.locator('.tv-row.next [data-col="date"]').click();
  await page.screenshot({ path: 'screenshots/table-empty-rows-dark.png', animations: 'disabled' });
});

for (const theme of ['dark', 'light', 'pink'] as const) {
  test(`reports view (${theme})`, async ({ page }) => {
    await open(page, 'reports', theme);
    await page.locator('.rv-line[data-project]').first().click();
    await page.waitForTimeout(100);
    await page.screenshot({ path: `screenshots/reports-${theme}.png`, animations: 'disabled' });
  });
}

test('hourly rate in the project dialog', async ({ page }) => {
  await open(page, 'reports');
  await page.locator('.rv-line[data-project]').first().getByRole('button', { name: /\/h/ }).click();
  await expect(page.getByLabel('Hourly rate')).toBeVisible();
  await page.screenshot({ path: 'screenshots/project-rate-dark.png', animations: 'disabled' });
});

test('reports: hiding columns', async ({ page }) => {
  await open(page, 'reports');
  const projects = page.getByTestId('report-projects');
  await projects.getByRole('button', { name: 'Columns' }).click();
  const menu = page.getByRole('group', { name: 'Columns' });
  await menu.getByLabel('Rate').uncheck();
  await menu.getByLabel('Billable').uncheck();
  await projects.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'screenshots/reports-columns-dark.png', animations: 'disabled' });
});

test('reports: a span of months picked with Shift+click, by week', async ({ page }) => {
  await open(page, 'reports');
  await pickPeriod(page, async (picker) => {
    await picker.locator('.pp-cell[data-month="2026-10"]').click();
    await picker.locator('.pp-cell[data-month="2026-12"]').click({ modifiers: ['Shift'] });
  });
  await page.getByTestId('report-breakdown').getByRole('button', { name: 'Weeks' }).click();
  await page.getByTestId('range-title').click();
  await expect(page.getByRole('dialog')).toHaveCSS('transform', 'none'); // opened
  await page.getByRole('dialog').locator('[data-year="2026"] .pp-cell[data-week="44"]').hover();
  await page.screenshot({ path: 'screenshots/reports-range-dark.png', animations: 'disabled' });
});

test('changes: scrubbing back through history (week)', async ({ page, request }) => {
  await seedHistory(request);
  await open(page, 'week');
  await openChangesAt(page, 4);
  const bar = (await page.locator('.changes-bar').boundingBox())!;
  await page.mouse.move(bar.x + bar.width * 0.62, bar.y + bar.height / 2);
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'screenshots/changes-dark.png', animations: 'disabled' });
});

test('changes: entries pop in while scrubbing (history, mid-animation)', async ({
  page,
  request,
}) => {
  await seedHistory(request);
  await open(page, 'week');
  await openChangesAt(page, 6); // just before Tuesday's entries were tracked
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'screenshots/changes-pop-dark.png' });
});

test('changes: month view at an earlier version (history, light)', async ({ page, request }) => {
  await seedHistory(request);
  await open(page, 'month', 'light');
  await openChangesAt(page, 9);
  await page.screenshot({ path: 'screenshots/changes-month-light.png', animations: 'disabled' });
});

/** Meetings around the sample week: some tracked, some not, some still to come. */
const SAMPLE_MEETINGS: FeedEvent[] = [
  {
    uid: 'standup',
    title: 'Standup',
    start: '20261019T090000',
    end: '20261019T091500',
    rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  },
  { uid: 'review', title: 'Design review', start: '20261130T101500', end: '20261130T111500' },
  { uid: 'acme', title: 'Acme weekly', start: '20261201T111500', end: '20261201T120000' },
  { uid: 'nw', title: 'Northwind sync', start: '20261202T113000', end: '20261202T120000' },
  { uid: 'call', title: 'Customer call', start: '20261202T133000', end: '20261202T141500' },
  { uid: 'sprint', title: 'Sprint planning', start: '20261203T100000', end: '20261203T113000' },
  { uid: 'conf', title: 'Oslo Tech Conference', start: '20261203', end: '20261204' },
  { uid: 'demo', title: 'Customer demo', start: '20261204T130000', end: '20261204T140000' },
];

async function withCalendar(request: APIRequestContext, run: () => Promise<void>) {
  const feed = await serveFeed(() => ics('Work', SAMPLE_MEETINGS));
  try {
    const res = await request.post('/api/calendars', { data: { url: feed.url } });
    expect(res.ok(), await res.text()).toBe(true);
    await run();
  } finally {
    await feed.close();
  }
}

test('calendar: meetings next to tracked time (week)', async ({ page, request }) => {
  await withCalendar(request, async () => {
    await open(page, 'week');
    await expect(page.locator('.tg-cal').first()).toBeVisible();
    await page.locator('.tg-cal.untracked').filter({ hasText: 'Northwind sync' }).hover();
    await expect(page.getByTestId('meeting-card')).toBeVisible();
    await page.screenshot({ path: 'screenshots/calendar-week-dark.png', animations: 'disabled' });
  });
});

test('calendar: tracked meetings keep their space when their entries are hidden', async ({
  page,
  request,
}) => {
  await withCalendar(request, async () => {
    await open(page, 'week', 'light');
    await page.locator('[data-project-row="sample-project-3"]').click({ modifiers: ['Alt'] }); // only Hiring
    await expect(page.locator('.tg-cal').first()).toBeVisible();
    await page.screenshot({
      path: 'screenshots/calendar-hidden-projects-light.png',
      animations: 'disabled',
    });
  });
});

test('calendar: untracked meetings per day (month, light)', async ({ page, request }) => {
  await withCalendar(request, async () => {
    await open(page, 'month', 'light');
    await expect(page.getByTestId('untracked-meetings').first()).toBeVisible();
    await page.screenshot({ path: 'screenshots/calendar-month-light.png', animations: 'disabled' });
  });
});

test('calendar: subscribe dialog', async ({ page }) => {
  await open(page, 'week');
  await page.getByRole('button', { name: 'Add your calendar to see what isn’t tracked' }).click();
  await page
    .getByLabel('Paste the calendar’s iCal address')
    .fill(
      'https://calendar.google.com/calendar/ical/you%40example.com/private-5c1f0e9d2b7a4c3e8f6a1b0d9e2c4f7a/basic.ics',
    );
  await page.screenshot({
    path: 'screenshots/calendar-subscribe-dark.png',
    animations: 'disabled',
  });
});

test('period picker: scrolled back to New Year, December to January picked', async ({ page }) => {
  await open(page, 'reports');
  await page.getByTestId('range-title').click();
  const picker = page.getByRole('dialog');
  await picker.getByTestId('period-timeline').hover();
  await page.mouse.wheel(0, -500);
  await picker.locator('[data-month="2025-12"]').click();
  await picker.locator('[data-month="2026-01"]').click({ modifiers: ['Shift'] });
  await picker.locator('[data-month="2026-01"]').hover();
  await page.waitForTimeout(400);
  await page.screenshot({
    path: 'screenshots/period-picker-new-year-dark.png',
    animations: 'disabled',
  });
});

test('reports: hours chart by day, hovering a day', async ({ page }) => {
  await open(page, 'reports');
  await pickPreset(page, 'Last month');
  const chart = page.getByTestId('hours-chart');
  await chart.locator('.hc-col[data-from="2026-11-18"]').hover();
  await expect(page.getByTestId('hours-tip')).toBeVisible();
  await page.screenshot({ path: 'screenshots/reports-chart-dark.png', animations: 'disabled' });
});

test('reports: hours chart by week (light)', async ({ page }) => {
  await open(page, 'reports', 'light');
  await pickPreset(page, 'This year');
  await page.getByTestId('hours-chart').getByRole('button', { name: 'Weeks' }).click();
  await page.screenshot({ path: 'screenshots/reports-chart-light.png', animations: 'disabled' });
});

test('reports: a week of the breakdown expanded into its projects', async ({ page }) => {
  await open(page, 'reports');
  await pickPreset(page, 'Last month');
  const breakdown = page.getByTestId('report-breakdown');
  const row = breakdown.locator('.rv-period', { hasText: 'Week 47' });
  await row.click();
  await breakdown.locator('.rv-period', { hasText: 'Week 48' }).click();
  await breakdown.scrollIntoViewIfNeeded();
  await row.hover();
  await page.screenshot({ path: 'screenshots/reports-breakdown-dark.png', animations: 'disabled' });
});

test('table: this year, the title a button for the period picker', async ({ page }) => {
  await open(page, 'table');
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('time.prefs.v1')!);
    delete prefs.tablePeriod;
    localStorage.setItem('time.prefs.v1', JSON.stringify(prefs));
  });
  await page.reload();
  await expect(page.getByTestId('range-title')).toHaveText('2026');
  await page.getByTestId('range-title').hover();
  await page.screenshot({ path: 'screenshots/table-year-dark.png', animations: 'disabled' });
});

test('table: a custom period picked in the period picker', async ({ page }) => {
  await open(page, 'table');
  await page.getByTestId('range-title').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('transform', 'none'); // opened
  await dialog.locator('.pp-cell[data-month="2026-10"]').click();
  await dialog
    .locator('[data-year="2026"] .pp-cell[data-week="48"]')
    .click({ modifiers: ['Shift'] });
  await dialog.locator('[data-year="2026"] .pp-cell[data-week="48"]').hover();
  await page.screenshot({
    path: 'screenshots/table-custom-period-dark.png',
    animations: 'disabled',
  });
});

test('calendar: dropping an exported .ics file', async ({ page }) => {
  await open(page, 'week');
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['BEGIN:VCALENDAR'], 'work.ics', { type: 'text/calendar' }));
    return transfer;
  });
  await page.locator('.view').dispatchEvent('dragenter', { dataTransfer });
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'screenshots/calendar-drop-dark.png', animations: 'disabled' });
});

test('reports: accumulated hours against the month before, hovering a day', async ({ page }) => {
  await open(page, 'reports');
  await pickPreset(page, 'Last month');
  const chart = page.getByTestId('accumulation-chart');
  await chart.scrollIntoViewIfNeeded();
  const plot = (await chart.locator('.ac-plot').boundingBox())!;
  await page.mouse.move(plot.x + (plot.width - 92) * (18 / 30), plot.y + 60);
  await expect(page.getByTestId('accumulation-tip')).toBeVisible();
  await page.screenshot({
    path: 'screenshots/reports-accumulated-dark.png',
    animations: 'disabled',
  });
});

test('reports: accumulated hours this month (light)', async ({ page }) => {
  await open(page, 'reports', 'light');
  await page.getByTestId('accumulation-chart').scrollIntoViewIfNeeded();
  await page.screenshot({
    path: 'screenshots/reports-accumulated-light.png',
    animations: 'disabled',
  });
});

test('track dialog beside the preview of what it would save (week)', async ({ page }) => {
  await open(page, 'week');
  await page.keyboard.press(']');
  await expect(page.locator('.page-ghost > *')).toHaveCount(0);
  await page.locator('.tg-scroll').evaluate((el) => (el.scrollTop = 7 * 56));
  const grid = (await page.getByTestId('time-grid').boundingBox())!;
  const col = grid.width / 7;
  await page.mouse.move(grid.x + col * 0.5, grid.y + 9 * 56);
  await page.mouse.down();
  await page.mouse.move(grid.x + col * 1.5, grid.y + 15.5 * 56, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.type('Acme onsite workshop');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/track-draft-week-dark.png', animations: 'disabled' });
});

test('table: hiding columns', async ({ page }) => {
  await open(page, 'table');
  await page.getByRole('button', { name: 'Columns' }).click();
  const menu = page.getByRole('group', { name: 'Columns' });
  await menu.getByLabel('Start').uncheck();
  await menu.getByLabel('End').uncheck();
  await page.screenshot({ path: 'screenshots/table-columns-dark.png', animations: 'disabled' });
});

test('week: a private note at a time of day, beside the entries', async ({ page, request }) => {
  const res = await request.post('/api/change', {
    data: {
      label: 'Add note',
      upsertNotes: [
        {
          id: 'timed-note',
          text: 'Call the bank about the invoice',
          days: ['2026-12-01'],
          time: { start: 13 * 60, end: 14 * 60 + 30 },
        },
      ],
    },
  });
  expect(res.ok()).toBe(true);
  await open(page, 'week');
  await page.screenshot({ path: 'screenshots/week-timed-note-dark.png', animations: 'disabled' });
});

test('week picker (the week view title)', async ({ page }) => {
  await open(page, 'week');
  await page.getByTestId('range-title').click();
  await page.locator('.date-picker [data-day="2026-12-09"]').hover();
  await page.screenshot({ path: 'screenshots/week-picker-dark.png', animations: 'disabled' });
});

test('zooming out from a week to its month leaves a trail', async ({ page }) => {
  await open(page, 'week', 'light');
  await page.keyboard.press('1');
  await page.waitForTimeout(100);
  await page.screenshot({ path: 'screenshots/zoom-trail-light.png' });
});

test('month picker (the month view title)', async ({ page }) => {
  await open(page, 'month');
  await page.getByTestId('range-title').click();
  await page.locator('.month-picker [data-month="2026-09"]').hover();
  await page.screenshot({ path: 'screenshots/month-picker-dark.png', animations: 'disabled' });
});

test('sidebar: projects switched on and off', async ({ page }) => {
  await open(page, 'week');
  const rows = page.locator('[data-project-row]:not([data-project-row="all"])');
  const a = (await rows.nth(2).boundingBox())!;
  const b = (await rows.nth(3).boundingBox())!;
  await page.mouse.move(a.x + 40, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.screenshot({ path: 'screenshots/sidebar-projects-dark.png', animations: 'disabled' });
});

test.describe('close up', () => {
  test.use({ deviceScaleFactor: 4 });
  test('the Cat, close up', async ({ page }) => {
    await open(page, 'month');
    const cat = page.getByTestId('cat');
    await expect(cat).toBeVisible();
    const box = (await cat.boundingBox())!;
    await page.screenshot({
      path: 'screenshots/cat-dark.png',
      clip: {
        x: Math.max(0, box.x - 40),
        y: box.y - 30,
        width: box.width + 80,
        height: box.height + 30,
      },
    });
  });

  test('the Cat on top of a dialog, close up', async ({ page }) => {
    await open(page, 'week');
    await page.locator('.tg-dayhead[data-day="2026-12-03"]').click();
    const cat = page.getByTestId('cat');
    await expect(cat).toHaveAttribute('data-on', 'dialog');
    await expect(cat).not.toHaveAttribute('data-pose', 'jump', { timeout: 3000 });
    const box = (await cat.boundingBox())!;
    await page.screenshot({
      path: 'screenshots/cat-on-dialog-dark.png',
      clip: { x: box.x - 120, y: box.y - 30, width: box.width + 240, height: box.height + 90 },
    });
  });
});

for (const theme of ['dark', 'light'] as const) {
  test(`sign-in page (${theme})`, async ({ browser }) => {
    const page = await browser.newPage({ storageState: { cookies: [], origins: [] } });
    await page.addInitScript(
      (t) => localStorage.setItem('time.prefs.v1', JSON.stringify({ theme: t })),
      theme,
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.getByLabel('Email').fill('ada@example.com');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `screenshots/sign-in-${theme}.png`, animations: 'disabled' });
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Continue with email' }).click();
      await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
      await page.getByLabel('Code').fill('042');
      await page.waitForTimeout(200);
      await page.screenshot({ path: 'screenshots/sign-in-code-dark.png', animations: 'disabled' });
    }
    await page.close();
  });
}

test('a new account is offered a passkey', async ({ browser }) => {
  const page = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await page.addInitScript(() =>
    localStorage.setItem('time.prefs.v1', JSON.stringify({ theme: 'dark' })),
  );
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  const email = `offer-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await page.getByLabel('Code').fill((await mailTo(page.request, email)).code);
  const offer = page.getByRole('dialog', { name: 'Add a passkey?' });
  await expect(offer).toHaveCSS('transform', 'none');
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'screenshots/passkey-offer-dark.png', animations: 'disabled' });
  await page.close();
});

test('account dialog: passkeys, a copy of your hours', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await open(page, 'week');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Account' });
  await expect(dialog).toHaveCSS('transform', 'none');
  if ((await dialog.getByTestId('passkey').count()) === 0) {
    await dialog.getByRole('button', { name: 'Add a passkey' }).click();
    await expect(dialog.getByTestId('passkey')).toHaveCount(1);
  }
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'screenshots/account-dialog-dark.png', animations: 'disabled' });
});
