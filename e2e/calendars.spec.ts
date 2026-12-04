import { expect, type Page, test } from '@playwright/test';
import type { Entry } from '../shared/types.ts';
import { ics, serveFeed, WEEK_MEETINGS } from './calendarFeed.ts';
import { open, resetDb, seed, settled, snapshot } from './helpers.ts';

const OWNER = 'me@example.com';
let feed: Awaited<ReturnType<typeof serveFeed>>;

test.beforeAll(async () => {
  feed = await serveFeed(() => ics(OWNER, WEEK_MEETINGS));
});
test.afterAll(async () => feed.close());

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  const at = (time: string) => new Date(`2026-12-01T${time}:00+01:00`).getTime();
  const tracked: Entry = {
    id: 'review',
    description: 'Design review',
    note: '',
    projectId: null,
    day: '2026-12-01',
    start: at('13:00'),
    end: at('14:00'),
    duration: 3_600_000,
    billable: false,
    locked: false,
    createdAt: 0,
    updatedAt: 0,
  };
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
    upsertEntries: [tracked],
  });
});

const meeting = (page: Page, title: string) => page.locator('.tg-cal').filter({ hasText: title });
const dialog = (page: Page) => page.getByRole('dialog');

async function subscribe(page: Page, url: string) {
  await page.getByRole('button', { name: 'Add your calendar to see what isn’t tracked' }).click();
  await dialog(page).getByLabel('Paste the calendar’s iCal address').fill(url);
  await dialog(page).getByRole('button', { name: 'Subscribe' }).click();
}

test('subscribe to a calendar and track the meetings that aren’t tracked', async ({
  page,
  request,
}) => {
  await open(page, 'week');
  // Pasted addresses often wrap; the line break is ignored.
  await subscribe(page, `${feed.url.slice(0, 25)}\n  ${feed.url.slice(25)}`);
  await expect(page.getByTestId('toast').first()).toContainText(`Subscribed to ${OWNER}`);
  await expect(page.locator('[data-calendar-row]')).toContainText(OWNER);

  // Meetings show behind the entries: tracked, untracked, upcoming; declined ones not at all.
  await expect(meeting(page, 'Customer call')).toHaveAttribute('data-status', 'untracked');
  await expect(meeting(page, 'Design review')).toHaveAttribute('data-status', 'tracked');
  // A tracked meeting is a thin strip beside the entry that tracks it: the entry keeps its width.
  const tracked = (await page.locator('.tg-event', { hasText: 'Design review' }).boundingBox())!;
  const review = (await meeting(page, 'Design review').boundingBox())!;
  expect(tracked.x + tracked.width).toBeLessThanOrEqual(review.x);
  expect(review.width).toBeLessThan(10);
  expect(tracked.width).toBeGreaterThan(120);
  await expect(meeting(page, 'Planning')).toHaveAttribute('data-status', 'upcoming');
  await expect(meeting(page, 'Standup')).toHaveCount(5); // a repeating event, Monday to Friday
  await expect(meeting(page, 'Declined meeting')).toHaveCount(0);
  await expect(page.getByTestId('day-lane').locator('.cal-chip')).toContainText('Team offsite');
  await expect(page.locator('.tg-dayhead[data-day="2026-12-02"] .untracked-badge')).toHaveText('2');

  // Track: the dialog opens with the meeting's time and title.
  await meeting(page, 'Customer call').getByRole('button', { name: 'Track' }).click();
  await expect(dialog(page).getByTestId('slot').locator('[data-col="start"]')).toHaveText('10:00');
  await expect(dialog(page).getByTestId('slot').locator('[data-col="end"]')).toHaveText('11:00');
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Customer call');
  await page.keyboard.press('Enter');
  await settled(page);
  expect((await snapshot(request)).entries.map((e) => e.description).sort()).toEqual([
    'Customer call',
    'Design review',
  ]);
  await expect(meeting(page, 'Customer call')).toHaveAttribute('data-status', 'tracked');

  // A click on a meeting tracks it — with the project its title names.
  await meeting(page, 'Acme sync').click();
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Acme sync');
  await expect(dialog(page).getByTestId('pill-project')).toContainText('Acme');
  await page.keyboard.press('Escape');

  // Hide the calendar from the sidebar, and show it again.
  await page.locator('[data-calendar-row]').click();
  await expect(page.locator('.tg-cal')).toHaveCount(0);
  await page.locator('[data-calendar-row]').click();
  await expect(meeting(page, 'Customer call')).toBeVisible();

  // The month view counts what isn't tracked per day; the count opens the day.
  await page.keyboard.press('1');
  const monday = page.locator('.mv-cell[data-day="2026-11-30"] [data-testid="untracked-meetings"]');
  await expect(monday).toContainText('2'); // standup + Acme sync
  await monday.click();
  await expect(page.getByTestId('range-title')).toContainText('Monday 30 November');
  await expect(meeting(page, 'Acme sync')).toBeVisible();
});

test('explains addresses that don’t work, and edits or removes a calendar', async ({ page }) => {
  await open(page, 'week');
  await subscribe(page, 'https://calendar.google.com/calendar/u/0?cid=bWVAZXhhbXBsZS5jb20');
  await expect(dialog(page).getByRole('alert')).toContainText('Secret address in iCal format');
  await dialog(page).getByLabel('Paste the calendar’s iCal address').fill(feed.missing);
  await dialog(page).getByRole('button', { name: 'Subscribe' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('doesn’t know this address');

  await dialog(page).getByLabel('Paste the calendar’s iCal address').fill(feed.url);
  await dialog(page).getByRole('button', { name: 'Subscribe' }).click();
  await expect(dialog(page)).toHaveCount(0);

  await page.getByRole('button', { name: `Edit ${OWNER}` }).click();
  // (The page's clock is pinned to NOW, the server's isn't: just check where it came from.)
  await expect(dialog(page)).toContainText(/Updated .* from 127\.0\.0\.1/);
  await expect(dialog(page).getByLabel('iCal address')).toHaveValue(''); // the secret isn't shown
  await dialog(page).getByLabel('Name').fill('Work');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-calendar-row]')).toContainText('Work');

  await page.getByRole('button', { name: 'Edit Work' }).click();
  await dialog(page).getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.locator('[data-calendar-row]')).toHaveCount(0);
  await expect(page.locator('.tg-cal')).toHaveCount(0);
});

/** Drops a file on the app the way the browser does: dragenter, dragover, drop with the file. */
async function dropFile(page: Page, name: string, content: string, type = 'text/calendar') {
  const dataTransfer = await page.evaluateHandle(
    ([n, c, t]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([c], n, { type: t }));
      return transfer;
    },
    [name, content, type],
  );
  const view = page.locator('.view');
  await view.dispatchEvent('dragenter', { dataTransfer });
  await expect(page.getByTestId('calendar-drop')).toBeVisible();
  await view.dispatchEvent('dragover', { dataTransfer });
  await view.dispatchEvent('drop', { dataTransfer });
  await expect(page.getByTestId('calendar-drop')).toHaveCount(0);
}

test('drop an exported .ics file to add a calendar, and a newer export to update it', async ({
  page,
}) => {
  await open(page, 'week');
  await dropFile(page, 'work.ics', ics('Work', WEEK_MEETINGS));
  await expect(page.getByTestId('toast').last()).toContainText('Added Work from work.ics');
  await expect(page.locator('[data-calendar-row]')).toHaveText(['Work']);
  await expect(meeting(page, 'Customer call')).toHaveAttribute('data-status', 'untracked');

  // A newer export (the browser named it differently) replaces the old one.
  const newer = [
    ...WEEK_MEETINGS.filter((m) => m.uid !== 'call'),
    { uid: 'board', title: 'Board meeting', start: '20261202T150000', end: '20261202T160000' },
  ];
  await dropFile(page, 'work (1).ics', ics('Work', newer));
  await expect(page.getByTestId('toast').last()).toContainText('Updated Work from work (1).ics');
  await expect(page.locator('[data-calendar-row]')).toHaveCount(1);
  await expect(meeting(page, 'Board meeting')).toBeVisible();
  await expect(meeting(page, 'Customer call')).toHaveCount(0);

  // Not a calendar.
  await dropFile(page, 'notes.txt', 'hello', 'text/plain');
  await expect(page.getByTestId('toast').last()).toContainText('Only calendar files (.ics)');

  // The calendar's dialog says where it came from and takes a newer export too; Remove removes it.
  await page.getByRole('button', { name: 'Edit Work' }).click();
  await expect(dialog(page)).toContainText('Imported from work (1).ics');
  await expect(dialog(page).getByLabel('iCal address')).toHaveCount(0);
  await dialog(page)
    .getByTestId('calendar-file')
    .setInputFiles({
      name: 'work-dec.ics',
      mimeType: 'text/calendar',
      buffer: Buffer.from(ics('Renamed in Outlook', WEEK_MEETINGS)),
    });
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTestId('toast').last()).toContainText('Updated Work from work-dec.ics');
  await expect(meeting(page, 'Customer call')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Work' }).click();
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('[data-calendar-row]')).toHaveCount(0);
  await expect(page.locator('.tg-cal')).toHaveCount(0);
});

test('import an .ics file from the add-calendar dialog', async ({ page }) => {
  await open(page, 'week');
  await page.getByRole('button', { name: 'Add your calendar to see what isn’t tracked' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Import an .ics file…' })).toBeVisible();
  await dialog(page)
    .getByTestId('calendar-file')
    .setInputFiles({
      name: 'export.ics',
      mimeType: 'text/calendar',
      buffer: Buffer.from(ics('Jobb', WEEK_MEETINGS)),
    });
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('[data-calendar-row]')).toHaveText(['Jobb']);
  await expect(meeting(page, 'Planning')).toHaveAttribute('data-status', 'upcoming');
});

test('drag over the calendars in the sidebar to hide them all in one stroke', async ({
  page,
  request,
}) => {
  for (const name of ['Work', 'Family', 'Gym']) {
    const res = await request.post('/api/calendars/import', {
      data: { ics: ics(name, WEEK_MEETINGS), fileName: `${name}.ics` },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }
  await open(page, 'week');
  const rows = page.locator('[data-calendar-row]');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.tg-cal').first()).toBeVisible();
  const first = (await rows.nth(0).boundingBox())!;
  const last = (await rows.nth(2).boundingBox())!;
  await page.mouse.move(first.x + 40, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + 40, last.y + last.height / 2, { steps: 6 });
  await page.mouse.up();
  for (let i = 0; i < 3; i++) await expect(rows.nth(i)).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.tg-cal')).toHaveCount(0);
  // And back on with the keyboard, one at a time.
  await rows.nth(1).focus();
  await page.keyboard.press('Space');
  await expect(rows.nth(1)).toHaveAttribute('aria-checked', 'true');
});

test('hovering a meeting shows it; a click tracks it, or opens the entry that tracks it', async ({
  page,
}) => {
  await open(page, 'week');
  const res = await page.request.post('/api/calendars/import', {
    data: {
      ics: ics(OWNER, [
        ...WEEK_MEETINGS,
        {
          uid: 'long',
          title: 'Quarterly planning with the whole design and engineering team',
          start: '20261130T110000',
          end: '20261130T113000',
        },
      ]),
      fileName: 'work.ics',
    },
  });
  expect(res.ok()).toBe(true);
  await page.reload();
  const card = page.getByTestId('meeting-card');

  // Hover: a preview of the whole title — and what a click does — gone when the pointer leaves.
  await meeting(page, 'Quarterly planning').hover();
  await expect(card).toContainText('Quarterly planning with the whole design and engineering team');
  await expect(card).toContainText('11:00 – 11:30');
  await expect(card).toContainText('Click the meeting to track it');
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0);

  // A click on a meeting not tracked yet tracks it: the track dialog, filled in from the meeting.
  await meeting(page, 'Quarterly planning').click();
  await expect(card).toHaveCount(0);
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Quarterly planning');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  // A click on a tracked meeting (a strip beside its entry) opens the entry that tracks it.
  await meeting(page, 'Design review').hover();
  await expect(card).toContainText('Click the meeting to open its entry');
  await meeting(page, 'Design review').click();
  await expect(card).toHaveCount(0);
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Design review');
  await expect(dialog(page)).toContainText('13:00');
  await page.keyboard.press('Escape');

  // From the keyboard, Enter shows the meeting, kept open, with what there is to do.
  await meeting(page, 'Design review').focus();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('Tracked');
  await expect(card.getByRole('button', { name: 'Track this meeting' })).toHaveCount(0);
  await page.mouse.move(5, 5);
  await expect(card).toBeVisible(); // pinned
  await card.getByRole('button', { name: 'Open entry' }).click();
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Design review');
  await page.keyboard.press('Escape');

  // The + on a meeting still tracks it in one go.
  await meeting(page, 'Customer call').getByRole('button', { name: 'Track Customer call' }).click();
  await expect(dialog(page).getByTestId('pill-description')).toContainText('Customer call');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap on a meeting shows it, with Track', async ({ page }) => {
    await open(page, 'week');
    const res = await page.request.post('/api/calendars/import', {
      data: { ics: ics(OWNER, WEEK_MEETINGS), fileName: 'work.ics' },
    });
    expect(res.ok()).toBe(true);
    await page.reload();
    const card = page.getByTestId('meeting-card');
    await meeting(page, 'Acme sync').tap();
    await expect(card).toContainText('Acme sync');
    await expect(card).toContainText('Not tracked yet');
    await expect(page.getByTestId('pill-description')).toHaveCount(0); // shown, not tracked yet
    await card.getByRole('button', { name: 'Track this meeting' }).click();
    await expect(dialog(page).getByTestId('pill-description')).toContainText('Acme sync');
  });
});

test('a tracked meeting is a strip only while the entry covering it is on screen', async ({
  page,
}) => {
  await open(page, 'week');
  const res = await page.request.post('/api/calendars/import', {
    data: { ics: ics(OWNER, WEEK_MEETINGS), fileName: 'work.ics' },
  });
  expect(res.ok()).toBe(true);
  await page.reload();
  const review = meeting(page, 'Design review');
  await expect(review).toHaveClass(/strip/);

  // The entry that tracks it has no project: switch "No project" off — the meeting gets its space back.
  await page.locator('[data-project-row=""]').click();
  await expect(page.locator('.tg-event', { hasText: 'Design review' })).toHaveCount(0);
  await expect(review).not.toHaveClass(/strip/);
  await expect(review).toHaveAttribute('data-status', 'tracked'); // still tracked, by the hidden entry
  await expect(review).toContainText('Design review');
  expect((await review.boundingBox())!.width).toBeGreaterThan(100);

  await page.locator('[data-project-row=""]').click();
  await expect(review).toHaveClass(/strip/);
});
