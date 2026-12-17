import { expect, test } from '@playwright/test';
import type { Entry } from '../shared/types.ts';
import {
  open,
  pickPeriod,
  pickPreset,
  readClipboard,
  resetDb,
  seed,
  settled,
  snapshot,
} from './helpers.ts';

const HOUR = 3_600_000;
const entry = (id: string, day: string, hours: number, fields: Partial<Entry> = {}): Entry => ({
  id,
  description: '',
  note: '',
  projectId: 'acme',
  day,
  start: null,
  end: null,
  duration: hours * HOUR,
  billable: true,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  await seed(request, {
    upsertProjects: [
      {
        id: 'acme',
        name: 'Acme',
        color: '#5e6ad2',
        rate: null,
        currency: 'NOK',
        archived: false,
        createdAt: 0,
      },
    ],
    upsertEntries: [
      entry('a', '2026-12-01', 7.5, { description: 'Design review' }),
      entry('b', '2026-12-02', 2, { description: 'Design review' }),
      entry('c', '2026-12-02', 1, { description: 'Standup', billable: false }),
      entry('d', '2026-11-27', 4, { description: 'Kickoff' }),
    ],
  });
});

test('monthly report: set an hourly rate, see the billable amount, switch months, copy', async ({
  page,
  request,
}) => {
  await open(page, 'month');
  await page.keyboard.press('5');
  await expect(page.getByTestId('range-title')).toContainText('December');
  const amount = page.getByTestId('report-amount');
  await expect(amount).toHaveText('—');

  // Billable time without a rate is called out; set the rate from there.
  const notices = page.getByTestId('report-notices');
  await expect(notices).toContainText('9.5 h billable on Acme, which has no hourly rate');
  await notices.getByRole('button', { name: 'Set rate' }).click();
  await page.getByLabel('Hourly rate').fill('1 200');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(amount).toHaveText(/NOK\s11,400/);
  await expect(page.getByTestId('report-total')).toHaveText(/NOK\s11,400/);
  await expect(notices).toHaveCount(0);
  await settled(page);
  expect((await snapshot(request)).projects[0]).toMatchObject({ rate: 1200, currency: 'NOK' });

  // Tasks, grouped by description.
  const acme = page.locator('.rv-line[data-project="acme"]');
  await expect(acme).toContainText('10.5');
  await acme.click();
  await expect(page.locator('.rv-task')).toHaveText([/Design review.*9\.5.*9\.5/, /Standup.*1.*0/]);

  // Copy as a sheet: one row per task, decimal hours.
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByTestId('toast').first()).toContainText('Copied the December 2026 report');
  const tsv = await readClipboard(page);
  expect(tsv.split('\n')[0]).toBe(
    'Month\tProject\tTask\tHours\tBillable hours\tRate\tCurrency\tAmount',
  );
  expect(tsv).toContain('2026-12\tAcme\tDesign review\t9.5\t9.5\t1200\tNOK\t11400');

  // November, from the period picker behind the title.
  await pickPeriod(page, (p) => p.locator('.pp-cell[data-month="2026-11"]').click());
  await expect(page.getByTestId('range-title')).toContainText('November');
  await expect(amount).toHaveText(/NOK\s4,800/);
});

test('columns can be hidden in both tables; copy leaves them out; remembered', async ({ page }) => {
  await open(page, 'reports');
  await pickPeriod(page, (p) => p.locator('.pp-cell[data-month="2026-12"]').click());
  const projects = page.getByTestId('report-projects');
  const breakdown = page.getByTestId('report-breakdown');
  const projectHeaders = projects.locator('thead th');
  const breakdownHeaders = breakdown.locator('thead th');
  await expect(projectHeaders).toHaveText(['Project', 'Hours', 'Billable', 'Rate', 'Amount']);
  await expect(breakdownHeaders).toHaveText(['Week', 'Hours', 'Billable', 'Amount']);

  // Press on Rate and drag down over Amount: both hidden in one stroke.
  await projects.getByRole('button', { name: 'Columns' }).click();
  const menu = page.getByRole('group', { name: 'Columns' });
  const rate = (await menu.getByRole('checkbox', { name: 'Rate' }).boundingBox())!;
  const amount = (await menu.getByRole('checkbox', { name: 'Amount' }).boundingBox())!;
  await page.mouse.move(rate.x + 10, rate.y + rate.height / 2);
  await page.mouse.down();
  await page.mouse.move(amount.x + 10, amount.y + amount.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(menu.getByRole('checkbox', { name: 'Amount' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(projectHeaders).toHaveText(['Project', 'Hours', 'Billable']);
  await expect(projects.locator('tfoot td')).toHaveCount(3);
  // The breakdown follows (it has no Rate column, so one is hidden there).
  await expect(breakdownHeaders).toHaveText(['Week', 'Hours', 'Billable']);
  await expect(breakdown.getByRole('button', { name: 'Columns · 1 hidden' })).toBeVisible();

  // Copy gives what's shown.
  await projects.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByTestId('toast').first()).toContainText('Copied');
  expect((await readClipboard(page)).split('\n')).toEqual([
    'Month\tProject\tTask\tHours\tBillable hours',
    '2026-12\tAcme\tDesign review\t9.5\t9.5',
    '2026-12\tAcme\tStandup\t1\t0',
  ]);

  // Remembered, and easy to undo.
  await page.reload();
  await expect(projectHeaders).toHaveText(['Project', 'Hours', 'Billable']);
  await projects.getByRole('button', { name: 'Columns · 2 hidden' }).click();
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(projectHeaders).toHaveCount(5);
});

test('pick a week, a span of months by Shift+click or drag, presets and drill-down', async ({
  page,
  request,
}) => {
  const acme = (await snapshot(request)).projects[0];
  await seed(request, { upsertProjects: [{ ...acme, rate: 1200 }] });
  await open(page, 'reports');
  const title = page.getByTestId('range-title');
  const amount = page.getByTestId('report-amount');
  const picker = page.getByRole('dialog', { name: 'Period for the report' });
  const week = (n: number) => picker.locator(`[data-year="2026"] .pp-cell[data-week="${n}"]`);
  const month = (m: string) => picker.locator(`.pp-cell[data-month="${m}"]`);
  await expect(amount).toHaveText(/NOK\s11,400/);
  // The period picker is behind the title, not on the page.
  await expect(page.getByTestId('period-picker')).toHaveCount(0);
  await title.click();
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: 'All time' })).toHaveCount(0); // that's the table's
  await picker.getByRole('button', { name: 'Cancel' }).click();

  // A week: 30 Nov – 6 Dec has 9.5 billable hours.
  await pickPeriod(page, () => week(49).click());
  await expect(title).toContainText('Week 49');
  await expect(amount).toHaveText(/NOK\s11,400/);
  await page.getByRole('button', { name: 'Previous', exact: true }).click(); // steps by week
  await expect(title).toContainText('Week 48');
  await expect(amount).toHaveText(/NOK\s4,800/);

  // Shift+click spans from the last pick to another: November through December.
  await pickPeriod(page, async () => {
    await month('2026-11').click();
    await month('2026-12').click({ modifiers: ['Shift'] });
    await expect(picker.getByTestId('range-summary')).toContainText('1 Nov – 31 Dec 2026');
  });
  await expect(title).toContainText('1 Nov – 31 Dec 2026');
  await expect(amount).toHaveText(/NOK\s16,200/);

  // …broken down by month or by week. A row expands into its projects in place; "Open" makes it
  // the report period.
  const breakdown = page.getByTestId('report-breakdown');
  await expect(breakdown.locator('.rv-period')).toHaveText([
    /November 2026.*4.*NOK\s4,800/,
    /December 2026.*10\.5.*NOK\s11,400/,
  ]);
  const december = breakdown.locator('.rv-period', { hasText: 'December 2026' });
  await december.click();
  await expect(december).toHaveAttribute('aria-expanded', 'true');
  await expect(breakdown.locator('[data-period-project]')).toHaveText([/Acme\s*10\.5\s*9\.5/]);
  await expect(title).toContainText('1 Nov – 31 Dec 2026'); // the period stays
  await december.click();
  await expect(breakdown.locator('[data-period-project]')).toHaveCount(0);

  await breakdown.getByRole('button', { name: 'Weeks' }).click();
  await expect(breakdown.locator('.rv-period').first()).toContainText('Week 44');
  await breakdown
    .locator('.rv-period', { hasText: 'Week 48' })
    .getByRole('button', { name: 'Open week' })
    .click();
  await expect(title).toContainText('Week 48');

  // Drag across weeks.
  await pickPeriod(page, async () => {
    const from = (await week(45).boundingBox())!;
    const to = (await week(47).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();
  });
  await expect(title).toContainText('2–22 Nov 2026');

  // Presets.
  await pickPreset(page, 'Last month');
  await expect(title).toContainText('November');
  await pickPreset(page, 'This week');
  await expect(title).toContainText('Week 49');
});

test('the period picker scrolls through the years: across New Year, whole years, a drag past the edge', async ({
  page,
}) => {
  await open(page, 'reports');
  const title = page.getByTestId('range-title');
  const picker = page.getByRole('dialog', { name: 'Period for the report' });
  const timeline = picker.getByTestId('period-timeline');
  const summary = picker.getByTestId('range-summary');
  const year = (y: number) => picker.locator(`.pp-track[data-year="${y}"]`);
  await title.click();

  // It opens on the period's year, the years either side a scroll away.
  await expect(year(2026)).toBeInViewport({ ratio: 0.95 });
  await expect(year(2025)).not.toBeInViewport({ ratio: 0.5 });
  await expect(year(2024)).toHaveCount(1);
  await expect(year(2027)).toHaveCount(1);

  // A mouse wheel scrolls back to New Year: click December 2025, Shift+click January 2026.
  await timeline.hover();
  await page.mouse.wheel(0, -500);
  await expect(picker.locator('[data-month="2025-12"]')).toBeInViewport();
  await expect(picker.locator('[data-month="2026-01"]')).toBeInViewport();
  await picker.locator('[data-month="2025-12"]').click();
  await picker.locator('[data-month="2026-01"]').click({ modifiers: ['Shift'] });
  await expect(summary).toHaveText(/1 Dec 2025 – 31 Jan 2026\s*62 days/);
  await picker.getByRole('button', { name: 'Show report' }).click();
  await expect(title).toHaveText(/1 Dec 2025 – 31 Jan 2026/);

  // Whole years: click 2025, Shift+click 2026.
  await title.click();
  await year(2025).locator('.pp-row.years .pp-cell').click();
  await expect(summary).toHaveText(/^2025/);
  await year(2026)
    .locator('.pp-row.years .pp-cell')
    .click({ modifiers: ['Shift'] });
  await expect(summary).toHaveText(/1 Jan 2025 – 31 Dec 2026\s*730 days/);
  await picker.getByRole('button', { name: 'Cancel' }).click();

  // Drag from November past the left edge: the timeline scrolls along into 2025.
  await pickPeriod(page, async () => {
    // A preset out of sight is scrolled to.
    await picker.getByRole('button', { name: 'This month' }).click();
    await expect(picker.locator('[data-month="2026-11"]')).toBeInViewport();
    await expect(year(2026)).toBeInViewport({ ratio: 0.95 });
    const nov = (await picker.locator('[data-month="2026-11"]').boundingBox())!;
    const box = (await timeline.boundingBox())!;
    const y = nov.y + nov.height / 2;
    await page.mouse.move(nov.x + nov.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, y, { steps: 4 });
    await page.mouse.move(box.x - 30, y + 80, { steps: 2 }); // out of the timeline, still months
    await expect(summary).toHaveText(/1 \w+ 2025 – 30 Nov 2026/);
    await page.mouse.up();
  });
  await expect(title).toHaveText(/2025 – 30 Nov 2026/);

  // The scrollbar is a slim line of its own (the native one is hidden): drag its handle to scroll.
  await title.click();
  await expect(picker).toHaveCSS('transform', 'none'); // opened
  const scrolled = () => timeline.evaluate((el) => el.scrollLeft);
  const before = await scrolled();
  const handle = (await picker.getByTestId('period-scrollbar').locator('.pp-thumb').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + handle.height / 2, {
    steps: 3,
  });
  await page.mouse.up();
  expect(await scrolled()).toBeGreaterThan(before + 150);
  await picker.getByRole('button', { name: 'Cancel' }).click();
});

test('hours chart: by day, week or month; hover or arrow keys read a column; a click drills in', async ({
  page,
  request,
}) => {
  await seed(request, {
    upsertEntries: [entry('e', '2026-12-02', 0.5, { projectId: null, billable: false })],
  });
  await open(page, 'reports');
  const chart = page.getByTestId('hours-chart');
  const heading = chart.getByRole('heading');
  await expect(heading).toHaveText('Hours by day');
  await expect(chart.locator('.hc-col')).toHaveCount(31);
  await expect(chart.getByRole('list', { name: 'Projects' })).toHaveText(/Acme.*No project/);

  // Hovering a day gives its total, the billable part and each project.
  await chart.locator('.hc-col[data-from="2026-12-02"]').hover();
  const tip = page.getByTestId('hours-tip');
  await expect(tip).toContainText('Wed 2 Dec');
  await expect(tip.locator('.hc-tip-total')).toHaveText(/3\.5 h\s*2 h billable/);
  await expect(tip.locator('.hc-tip-row')).toHaveText([/3\s*Acme/, /0\.5\s*No project/]);

  // …and so do the arrow keys.
  await chart.locator('.hc-plot').focus();
  await page.keyboard.press('Home');
  await expect(tip).toContainText('Tue 1 Dec');
  await expect(tip.locator('.hc-tip-total')).toContainText('7.5 h');

  // The table view lists every day.
  await chart.getByRole('button', { name: 'Table' }).click();
  const rows = page.getByTestId('hours-table').locator('tbody tr');
  await expect(rows).toHaveCount(31);
  await expect(rows.nth(1)).toHaveText(/Wed 2 Dec\s*3\s*0\.5\s*2\s*3\.5/);
  await chart.getByRole('button', { name: 'Chart' }).click();

  // By week; clicking a week reports on it.
  await chart.getByRole('button', { name: 'Weeks' }).click();
  await expect(heading).toHaveText('Hours by week');
  await expect(chart.locator('.hc-col')).toHaveCount(5);
  await chart.locator('.hc-col').first().click();
  await expect(page.getByTestId('range-title')).toContainText('Week 49');
  await expect(heading).toHaveText('Hours by day'); // a new period starts from its own default
  await expect(chart.locator('.hc-col')).toHaveCount(7);

  // A year is shown by month; a day opens in the day view.
  await pickPreset(page, 'This year');
  await expect(heading).toHaveText('Hours by month');
  await expect(chart.locator('.hc-col')).toHaveCount(12);
  await pickPreset(page, 'This month');
  await chart.locator('.hc-col[data-from="2026-12-01"]').click();
  await expect(page.getByTestId('range-title')).toContainText('Tuesday 1 December');
});

test('accumulated hours: the running total through the period, against the one before', async ({
  page,
}) => {
  await open(page, 'reports');
  const chart = page.getByTestId('accumulation-chart');
  await expect(chart.getByRole('list', { name: 'Lines' })).toHaveText(/December\s*November/);
  await expect(page.getByTestId('accumulation-total')).toHaveText('10.5 h');
  // November had nothing by its 2nd day.
  await expect(page.getByTestId('accumulation-pace')).toHaveText(
    '10.5 h ahead of November at this point',
  );

  // Arrow keys read it day by day; days still to come say so.
  await chart.locator('.ac-plot').focus();
  await page.keyboard.press('Home');
  const tip = page.getByTestId('accumulation-tip');
  await expect(tip).toContainText('Tue 1 Dec');
  await expect(tip.locator('.hc-tip-total')).toHaveText(/7\.5 h\s*7\.5 h billable/);
  await expect(tip.locator('.hc-tip-row')).toHaveText(/0\s*November, day 1/);
  await page.keyboard.press('ArrowRight');
  await expect(tip.locator('.hc-tip-total')).toHaveText(/10\.5 h\s*9\.5 h billable/);
  await page.keyboard.press('ArrowRight');
  await expect(tip.locator('.hc-tip-total')).toHaveText('Not yet');

  // The table lists every day.
  await chart.getByRole('button', { name: 'Table' }).click();
  const rows = page.getByTestId('accumulation-table').locator('tbody tr');
  await expect(rows).toHaveCount(31);
  await expect(rows.nth(1)).toHaveText(/Wed 2 Dec\s*10\.5\s*9\.5\s*0/);
  await expect(rows.nth(2)).toHaveText(/Thu 3 Dec\s*–\s*–\s*0/);

  // A month that's over is compared in total — and without anything to compare with, it isn't.
  await pickPreset(page, 'Last month');
  await expect(chart.getByRole('list', { name: 'Lines' })).toHaveText('November');
  await expect(page.getByTestId('accumulation-pace')).toHaveCount(0);
});
