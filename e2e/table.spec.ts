import { expect, test } from '@playwright/test';
import { open, pasteText, readClipboard, resetDb, seed, settled, snapshot } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const cell = (page: import('@playwright/test').Page, row: number, col: string) =>
  page.locator(`.tv-row[data-row="${row}"] [data-col="${col}"]`);

test('pastes a sheet with headers from Excel / Google Sheets and copies it back', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  const table = page.getByTestId('table');
  await table.focus();

  // Columns in a different order, Norwegian dates, decimal-comma hours, an unknown column, a multi-line cell.
  const fromSheets = [
    'Prosjekt\tBeskrivelse\tDato\tFra\tTil\tUke',
    'Acme\tKickoff meeting\t01.12.2026\t09:00\t10:15\t49',
    'Globex\t"Workshop\nwith notes"\t01.12.2026\t10:30\t12:00\t49',
    'Acme\tFollow-up\t02.12.2026\t8\t9.45\t49',
  ].join('\n');
  await pasteText(page, fromSheets);

  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(3);
  await expect(cell(page, 0, 'project')).toHaveText('Acme');
  await expect(cell(page, 1, 'duration')).toHaveText('1:30');
  await expect(cell(page, 2, 'start')).toHaveText('08:00');
  await expect(page.getByTestId('toast').first()).toContainText('3 created');
  await settled(page);

  const snap = await snapshot(request);
  expect(snap.projects.map((p) => p.name).sort()).toEqual(['Acme', 'Globex']);
  expect(snap.entries).toHaveLength(3);

  // Select all → copy: header row + rows in spreadsheet-native formats (durations as decimal hours,
  // which Excel reads as numbers), multi-line cell quoted.
  await table.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');
  expect(await readClipboard(page)).toBe(
    [
      'Date\tStart\tEnd\tDuration\tProject\tDescription\tBillable\tLocked',
      '2026-12-01\t09:00\t10:15\t1.25\tAcme\tKickoff meeting\tNo\tNo',
      '2026-12-01\t10:30\t12:00\t1.5\tGlobex\t"Workshop\nwith notes"\tNo\tNo',
      '2026-12-02\t08:00\t09:45\t1.75\tAcme\tFollow-up\tNo\tNo',
    ].join('\n'),
  );

  // Pasting the same block back over the first row changes nothing (round trip).
  await cell(page, 0, 'date').click();
  await page.keyboard.press('ControlOrMeta+V');
  await settled(page);
  expect((await snapshot(request)).entries).toHaveLength(3);
});

test('positional paste overwrites from the active cell, fills a selection, and undo restores it', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(page, '2026-12-01\t09:00\t10:00\t\t\tOne\n2026-12-01\t10:00\t11:00\t\t\tTwo');
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(2);

  // Paste a column of descriptions starting at row 1's description cell.
  await cell(page, 0, 'description').click();
  await pasteText(page, 'Alpha\nBeta');
  await expect(cell(page, 0, 'description')).toHaveText('Alpha');
  await expect(cell(page, 1, 'description')).toHaveText('Beta');

  // One value pasted over a 2-cell selection fills both.
  await cell(page, 0, 'project').click();
  await cell(page, 1, 'project').click({ modifiers: ['Shift'] });
  await pasteText(page, 'Internal');
  await expect(cell(page, 0, 'project')).toHaveText('Internal');
  await expect(cell(page, 1, 'project')).toHaveText('Internal');
  await expect(page.getByTestId('selection-stats')).toHaveText('2 rows selected');

  // Undo the fill, then the description paste.
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cell(page, 0, 'project')).toHaveText('');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cell(page, 0, 'description')).toHaveText('One');
  await settled(page);
  const snap = await snapshot(request);
  expect(snap.entries.map((e) => e.description).sort()).toEqual(['One', 'Two']);
});

test('types into cells like a spreadsheet', async ({ page, request }) => {
  await open(page, 'table');
  // Start typing in the "new entry" row: creates an entry on today, stacked from 09:00.
  await page.locator('.tv-row.next [data-col="description"]').click();
  await page.keyboard.type('Write report');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 'description')).toHaveText('Write report');
  await expect(cell(page, 0, 'date')).toContainText('2026-12-02');

  // Flexible time input: "1330" → 13:30, "45m" → 0:45.
  await cell(page, 0, 'start').click();
  await page.keyboard.type('1330');
  await page.keyboard.press('Tab');
  await expect(cell(page, 0, 'start')).toHaveText('13:30');
  await cell(page, 0, 'duration').click();
  await page.keyboard.type('45m');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 'end')).toHaveText('14:15');

  // Invalid input is rejected with a message and editing continues.
  await cell(page, 0, 'end').click();
  await page.keyboard.type('later');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toast').last()).toContainText("couldn't read “later” as a time");
  await page.keyboard.press('Escape');
  await expect(cell(page, 0, 'end')).toHaveText('14:15');

  // Clicking the checkbox toggles billable and selects the cell; Space toggles it back and forth.
  const billable = cell(page, 0, 'billable').getByRole('checkbox');
  await billable.click();
  await expect(billable).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press(' ');
  await expect(billable).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press(' ');
  await expect(billable).toHaveAttribute('aria-checked', 'true');
  await settled(page);
  expect((await snapshot(request)).entries[0]).toMatchObject({
    description: 'Write report',
    billable: true,
  });

  await page.keyboard.press('ControlOrMeta+Backspace');
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(0);
  await settled(page);
  expect((await snapshot(request)).entries).toHaveLength(0);
});

test('pasting only dates adds rows without times; the duration is required', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(page, '01.12.2026\n02.12.2026\n03.12.2026');
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(3);
  for (const row of [0, 1, 2]) {
    await expect(cell(page, row, 'start')).toHaveText('');
    await expect(cell(page, row, 'end')).toHaveText('');
    await expect(cell(page, row, 'duration')).toHaveText('required');
  }
  await expect(page.getByTestId('missing-durations')).toHaveText('3 without a duration');

  // Fill the durations by selecting the three cells and typing once.
  await cell(page, 0, 'duration').click();
  await cell(page, 2, 'duration').click({ modifiers: ['Shift'] });
  await page.keyboard.type('7,5');
  await expect(page.getByText('fills 3 cells')).toBeVisible();
  await page.keyboard.press('Enter');
  for (const row of [0, 1, 2]) await expect(cell(page, row, 'duration')).toHaveText('7:30');
  await expect(page.getByTestId('missing-durations')).toHaveCount(0);

  await settled(page);
  const entries = (await snapshot(request)).entries;
  expect(entries.map((e) => [e.day, e.start, e.end, e.duration / 3_600_000]).sort()).toEqual([
    ['2026-12-01', null, null, 7.5],
    ['2026-12-02', null, null, 7.5],
    ['2026-12-03', null, null, 7.5],
  ]);
});

test('type over a selection to fill it, ⌫ to clear it', async ({ page, request }) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(
    page,
    [
      '2026-12-01\t09:00\t10:00\t\tAcme\tOne\tYes',
      '2026-12-01\t10:00\t12:00\t\tAcme\tTwo\tYes',
      '2026-12-02\t09:00\t11:00\t\tAcme\tThree\tYes',
    ].join('\n'),
  );
  await expect(page.locator('.tv-body .tv-row:not(.tv-ghost)')).toHaveCount(3);

  // Project + description of all rows → typing fills both columns of every row.
  await cell(page, 0, 'project').click();
  await cell(page, 2, 'description').click({ modifiers: ['Shift'] });
  await page.keyboard.type('Huma');
  await page.keyboard.press('Enter');
  for (const row of [0, 1, 2]) {
    await expect(cell(page, row, 'project')).toHaveText('Huma');
    await expect(cell(page, row, 'description')).toHaveText('Huma');
  }
  // The selection stays, so ⌫ clears the same cells.
  await page.keyboard.press('Backspace');
  for (const row of [0, 1, 2]) {
    await expect(cell(page, row, 'project')).toHaveText('');
    await expect(cell(page, row, 'description')).toHaveText('');
  }

  // Clearing start/end removes the time of day but keeps the hours.
  await cell(page, 0, 'start').click();
  await cell(page, 1, 'end').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(cell(page, 0, 'start')).toHaveText('');
  await expect(cell(page, 1, 'end')).toHaveText('');
  await expect(cell(page, 1, 'duration')).toHaveText('2:00');

  // Undo brings the times back.
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cell(page, 0, 'start')).toHaveText('09:00');

  await settled(page);
  const snap = await snapshot(request);
  expect(snap.entries.every((e) => e.description === '' && e.projectId === null)).toBe(true);
  expect(snap.projects.map((p) => p.name).sort()).toEqual(['Acme', 'Huma']);
});

test('typing over a selection shows the value in every selected cell as you type', async ({
  page,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(page, '01.12.2026\t\t\t1\n02.12.2026\t\t\t2\n03.12.2026\t\t\t3');
  await cell(page, 0, 'project').click();
  await cell(page, 2, 'project').click({ modifiers: ['Shift'] });
  await page.keyboard.type('Hu');
  // The active cell has the input; the other selected cells mirror it.
  await expect(cell(page, 2, 'project').locator('input')).toHaveValue('Hu');
  await expect(cell(page, 0, 'project')).toHaveText('Hu');
  await expect(cell(page, 1, 'project')).toHaveText('Hu');
  await page.keyboard.type('ma');
  await expect(cell(page, 0, 'project')).toHaveText('Huma');
  await page.keyboard.press('Escape'); // cancel: nothing changes
  await expect(cell(page, 1, 'project')).toHaveText('');
});

test('double-clicking a date opens a month calendar', async ({ page, request }) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(page, '01.12.2026\t\t\t1');
  await cell(page, 0, 'date').dblclick();
  const picker = page.locator('.date-picker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.dp-title')).toContainText('December');
  await expect(picker.locator('.dp-day.selected')).toHaveText('1');
  await picker.locator('[data-day="2026-12-15"]').click();
  await expect(picker).toBeHidden();
  await expect(cell(page, 0, 'date')).toContainText('2026-12-15');

  // Keyboard: arrows move, Enter picks.
  await cell(page, 0, 'date').dblclick();
  await expect(picker.locator('[data-day="2026-12-15"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 'date')).toContainText('2026-12-23');
  await settled(page);
  expect((await snapshot(request)).entries[0].day).toBe('2026-12-23');
});

test('Space or Enter toggles Billable for every selected row', async ({ page, request }) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(
    page,
    [
      '2026-12-01\t\t\t1\t\tOne\tYes',
      '2026-12-02\t\t\t1\t\tTwo\tNo',
      '2026-12-03\t\t\t1\t\tThree\tYes',
    ].join('\n'),
  );
  const box = (row: number) => cell(page, row, 'billable').getByRole('checkbox');
  const states = async () => Promise.all([0, 1, 2].map((r) => box(r).getAttribute('aria-checked')));

  await cell(page, 0, 'billable').click({ position: { x: 8, y: 8 } });
  await cell(page, 2, 'billable').click({ modifiers: ['Shift'], position: { x: 8, y: 8 } });
  await page.keyboard.press(' '); // mixed → all on
  await expect.poll(states).toEqual(['true', 'true', 'true']);
  await page.keyboard.press(' '); // all on → all off
  await expect.poll(states).toEqual(['false', 'false', 'false']);
  await page.keyboard.press('Enter');
  await expect.poll(states).toEqual(['true', 'true', 'true']);

  await page.keyboard.press('ControlOrMeta+Z'); // one undo step for the whole toggle
  await expect.poll(states).toEqual(['false', 'false', 'false']);
  await settled(page);
  expect((await snapshot(request)).entries.every((e) => !e.billable)).toBe(true);
});

test('sort by any column from the header’s sort button; clicking the header still selects', async ({
  page,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  await pasteText(
    page,
    [
      '01.12.2026\t\t\t3\t\tCharlie',
      '02.12.2026\t\t\t1\t\tAlpha',
      '03.12.2026\t\t\t2\t\tBravo',
    ].join('\n'),
  );
  await expect(page.getByRole('button', { name: /^Sort$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Paste rows' })).toHaveCount(0);
  const descriptions = () =>
    page.locator('.tv-body .tv-row:not(.tv-ghost) [data-col="description"]').allTextContents();
  const header = (col: string) => page.locator(`.tv-head [data-col="${col}"]`);

  await header('duration').hover();
  await header('duration').getByRole('button', { name: 'Sort by Duration' }).click();
  await expect(header('duration')).toHaveAttribute('aria-sort', 'ascending');
  await expect.poll(descriptions).toEqual(['Alpha', 'Bravo', 'Charlie']);
  await header('duration').getByRole('button', { name: 'Sort by Duration' }).click();
  await expect(header('duration')).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(descriptions).toEqual(['Charlie', 'Bravo', 'Alpha']);
  await expect(header('date')).toHaveAttribute('aria-sort', 'none');

  // Clicking the header (not the button) selects the column, as before.
  await header('description').click();
  await expect(page.getByTestId('selection-stats')).toContainText('3 rows selected');

  // The sort is remembered.
  await page.reload();
  await expect(header('duration')).toHaveAttribute('aria-sort', 'descending');
});

test('opens scrolled to the end, with empty rows below the data to type or paste into', async ({
  page,
}) => {
  await open(page, 'table');
  await page.getByTestId('table').focus();
  // Enough rows to need scrolling.
  const days = Array.from(
    { length: 30 },
    (_, i) => `${String(i + 1).padStart(2, '0')}.12.2026\t\t\t1\t\tRow ${i + 1}`,
  );
  await pasteText(page, days.join('\n'));
  await expect(page.getByTestId('toast').first()).toContainText('30 created');
  const count = page.locator('.tv-footer');

  // Back to this month: scrolled to the end — the last entry and the empty rows below are in view.
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.tv-row[data-row="29"]')).toBeInViewport();
  await expect(page.locator('.tv-row.next')).toBeInViewport();
  expect(await page.getByTestId('table').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  // Scrolling past the data keeps revealing empty rows.
  const scroller = page.getByTestId('table');
  const before = await scroller.evaluate((el) => el.scrollHeight);
  await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(() => scroller.evaluate((el) => el.scrollHeight)).toBeGreaterThan(before);

  // Paste a week into an empty row well below the data: it lands right after the last entry.
  await scroller.evaluate((el) => (el.scrollTop = 0));
  await cell(page, 0, 'date').click();
  await page.keyboard.press('ControlOrMeta+ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.tv-row[data-row="33"] .tv-cell.active')).toBeVisible();
  await pasteText(
    page,
    ['Date\tDuration\tDescription', '07.12.2026\t7,5\tWeek A', '08.12.2026\t7,5\tWeek B'].join(
      '\n',
    ),
  );
  await expect(count).toContainText('32 entries');
  await expect(cell(page, 30, 'description')).toHaveText('Week A');
  await expect(cell(page, 31, 'description')).toHaveText('Week B');

  // Typing in an empty row adds the entry after the last one too.
  await cell(page, 40, 'description').click();
  await page.keyboard.type('Typed far below');
  await page.keyboard.press('Enter');
  await expect(cell(page, 32, 'description')).toHaveText('Typed far below');
  await expect(count).toContainText('33 entries');
  await expect(page.locator('.tv-row[data-row="33"] .tv-cell.active')).toHaveCount(1);
});

test('the table shows this year; its title opens the period picker; ‹ › step by the period', async ({
  page,
  request,
}) => {
  await seed(request);
  const days = (await snapshot(request)).entries.map((e) => e.day);
  const count = (from: string, to: string) => days.filter((d) => d >= from && d <= to).length;
  await open(page, 'table');
  // Nothing remembered: the year.
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('time.prefs.v1')!);
    delete prefs.tablePeriod;
    localStorage.setItem('time.prefs.v1', JSON.stringify(prefs));
  });
  await page.reload();

  const title = page.getByTestId('range-title');
  const footer = page.locator('.tv-footer');
  const dialog = page.getByRole('dialog');
  await expect(title).toHaveText('2026');
  await expect(footer).toContainText(`${count('2026-01-01', '2026-12-31')} entries`);
  // No period buttons, no view buttons: the title is the picker.
  await expect(page.getByRole('group', { name: 'Table period' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'View' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(title).toHaveText('2025');
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(title).toHaveText('2026');

  // A quarter.
  await title.click();
  await expect(title).toHaveAttribute('aria-expanded', 'true');
  await dialog.locator('.pp-row.quarters .pp-cell', { hasText: 'Q4' }).click();
  await expect(dialog.getByTestId('range-summary')).toHaveText(/Q4\s*2026/);
  await dialog.getByRole('button', { name: 'Show in table' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(title).toHaveText(/Q4\s*2026/);
  await expect(footer).toContainText(`${count('2026-10-01', '2026-12-31')} entries`);
  // ‹ › step by the period's own kind.
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(title).toHaveText(/Q3\s*2026/);
  await page.getByRole('button', { name: 'Next' }).click();

  // A month.
  await title.click();
  await dialog.getByRole('button', { name: 'This month' }).click();
  await dialog.getByRole('button', { name: 'Show in table' }).click();
  await expect(title).toHaveText(/December\s*2026/);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(title).toHaveText(/January\s*2027/);
  await page.getByRole('button', { name: 'Previous' }).click();

  // A span: click October, Shift+click November. Cancel keeps what was shown.
  await title.click();
  await dialog.locator('.pp-cell[data-month="2026-10"]').click();
  await dialog.locator('.pp-cell[data-month="2026-11"]').click({ modifiers: ['Shift'] });
  await expect(dialog.getByTestId('range-summary')).toHaveText(/1 Oct – 30 Nov 2026\s*61 days/);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toContainText('December');
  await title.click();
  await dialog.locator('.pp-cell[data-month="2026-10"]').click();
  await dialog.locator('.pp-cell[data-month="2026-11"]').click({ modifiers: ['Shift'] });
  await dialog.getByRole('button', { name: 'Show in table' }).click();
  await expect(title).toHaveText(/1 Oct – 30 Nov 2026/);
  await expect(footer).toContainText(`${count('2026-10-01', '2026-11-30')} entries`);
  // It's remembered.
  await page.reload();
  await expect(title).toHaveText(/1 Oct – 30 Nov 2026/);

  // All time: no stepping.
  await title.click();
  await dialog.getByRole('button', { name: 'All time' }).click();
  await expect(title).toHaveText('All time');
  await expect(footer).toContainText(`${days.length} entries`);
  await expect(page.getByRole('button', { name: 'Previous' })).toHaveCount(0);
  await title.click();
  await expect(dialog.getByRole('button', { name: 'All time' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the table and the calendar views follow each other to another period', async ({
  page,
  request,
}) => {
  await seed(request);
  await open(page, 'table');
  const title = page.getByTestId('range-title');
  await expect(title).toHaveText(/December\s*2026/);
  // Stepping the table moves the calendar views along.
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(title).toHaveText(/November\s*2026/);
  const nav = (view: string) =>
    page.locator('.nav-item').filter({ hasText: new RegExp(`^${view}`) });
  await nav('Week').click();
  await expect(title).toContainText('26 Oct – 1 Nov');
  // A calendar date outside the table's month: the table shows that date's month.
  await page.getByRole('button', { name: 'Previous' }).click();
  await nav('Table').click();
  await expect(title).toHaveText(/October\s*2026/);
});

test('columns can be hidden; copy and paste use the columns that are shown', async ({
  page,
  request,
}) => {
  await open(page, 'table');
  const table = page.getByTestId('table');
  const headers = page.locator('.tv-head [role="columnheader"]');
  await expect(headers).toHaveText(
    ['Date', 'Start', 'End', 'Duration', 'Project', 'Description', 'Billable', 'Locked'].map(
      (t) => new RegExp(`^${t}`),
    ),
  );

  // From the toolbar…
  await page.getByRole('button', { name: 'Columns' }).click();
  const menu = page.getByRole('group', { name: 'Columns' });
  // Press on Start and drag down over End: both hidden in one stroke.
  const start = (await menu.getByRole('checkbox', { name: 'Start' }).boundingBox())!;
  const end = (await menu.getByRole('checkbox', { name: 'End' }).boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 10, end.y + end.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(menu.getByRole('checkbox', { name: 'End' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Escape');
  // …or the header's right-click menu.
  await page.locator('.tv-head [data-col="locked"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Hide Locked' }).click();
  await expect(headers).toHaveCount(5);
  await expect(page.getByRole('button', { name: /Columns · 3 hidden/ })).toBeVisible();

  // Pasting four columns fills the four shown columns from the active cell.
  await table.focus();
  await page.keyboard.press('ControlOrMeta+ArrowDown'); // the new-entry row
  await pasteText(page, '2026-12-01\t2\tAcme\tReview');
  await settled(page);
  expect((await snapshot(request)).entries).toMatchObject([
    { day: '2026-12-01', duration: 2 * 3_600_000, description: 'Review', start: null },
  ]);

  // Copy gives what's shown.
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');
  expect(await readClipboard(page)).toBe(
    ['Date\tDuration\tProject\tDescription\tBillable', '2026-12-01\t2\tAcme\tReview\tNo'].join(
      '\n',
    ),
  );

  // Remembered, and easy to undo.
  await page.reload();
  await expect(headers).toHaveCount(5);
  await page.locator('.tv-head [data-col="date"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Show all columns' }).click();
  await expect(headers).toHaveCount(8);
});

test('drag over the Billable checkboxes to set them all; one undo', async ({ page, request }) => {
  const day = (d: number) => `2026-12-0${d}`;
  await seed(request, {
    upsertEntries: [1, 2, 3, 4, 5].map((d) => ({
      id: `e${d}`,
      description: `Work ${d}`,
      note: '',
      projectId: null,
      day: day(d),
      start: null,
      end: null,
      duration: 3_600_000,
      billable: d === 3,
      locked: false,
      createdAt: 0,
      updatedAt: 0,
    })),
  });
  await open(page, 'table');
  const check = (row: number) => cell(page, row, 'billable').getByRole('checkbox');
  const from = (await check(0).boundingBox())!;
  const to = (await check(3).boundingBox())!;
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await expect(check(0)).toHaveAttribute('aria-checked', 'true'); // flipped at once
  await page.mouse.move(to.x + 5, to.y + 5, { steps: 8 });
  await expect(check(3)).toHaveAttribute('aria-checked', 'true'); // shown while dragging
  await page.mouse.up();
  await settled(page);
  const billable = async () =>
    (await snapshot(request)).entries
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((e) => e.billable);
  expect(await billable()).toEqual([true, true, true, true, false]);

  await page.keyboard.press('ControlOrMeta+Z');
  await settled(page);
  expect(await billable()).toEqual([false, false, true, false, false]);
});

test('selecting past the top or bottom of the table scrolls it', async ({ page, request }) => {
  await seed(request);
  await open(page, 'table');
  await page.keyboard.press('['); // November: more rows than fit
  const scroller = page.getByTestId('table');
  await expect(page.locator('.tv-footer')).toContainText(/1\d\d entries/);
  const before = await scroller.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0); // opens at the end of the data
  const box = (await scroller.boundingBox())!;
  const lastVisible = page.locator('.tv-row[data-row] [data-col="description"]').nth(15);
  await lastVisible.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y - 60, { steps: 4 }); // above the table
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollTop), { timeout: 4000 })
    .toBeLessThan(before - 300);
  await page.mouse.up();
  await expect(page.getByTestId('selection-stats')).toContainText(/\d{2,} rows selected/);
});
