import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import type { Change, Entry } from '../shared/types.ts';
import { open, resetDb, settled, snapshot } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const entry = (id: string, day: string, hours: number, description = id): Entry => ({
  id,
  description,
  note: '',
  projectId: null,
  day,
  start: null,
  end: null,
  duration: hours * 3_600_000,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
});

async function change(request: APIRequestContext, label: string, body: Change) {
  const res = await request.post('/api/change', { data: { ...body, label } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Four changes: one in November, then add, edit and delete in December. */
async function history(request: APIRequestContext) {
  await change(request, 'Track November', { upsertEntries: [entry('nov', '2026-11-20', 3)] });
  await change(request, 'Paste 2 rows', {
    upsertEntries: [entry('a', '2026-12-01', 2, 'Alpha'), entry('b', '2026-12-01', 1, 'Beta')],
  });
  await change(request, 'Edit entry', {
    upsertEntries: [entry('a', '2026-12-01', 4, 'Alpha (longer)')],
  });
  await change(request, 'Delete entry', { deleteEntries: ['b'] });
}

const panel = (page: Page) => page.getByTestId('changes-panel');
const position = (page: Page) => page.getByTestId('changes-position');
const title = (page: Page) => page.getByTestId('changes-title');
const chip = (page: Page, id: string) => page.locator(`.view [data-entry-id="${id}"]`);

test('scrub back through changes in every view, then restore an earlier version', async ({
  page,
  request,
}) => {
  await history(request);
  await open(page, 'month');
  await expect(chip(page, 'a')).toBeVisible();
  await expect(chip(page, 'b')).toHaveCount(0);

  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(position(page)).toHaveText('4 / 4');
  await expect(title(page)).toHaveText('Now · Delete entry');
  await expect(page.locator('.view.past')).toHaveCount(0);

  // ← steps back one change: the deleted entry is there again, and the view says it's the past.
  await page.keyboard.press('ArrowLeft');
  await expect(position(page)).toHaveText('3 / 4');
  await expect(title(page)).toHaveText('Edit entry');
  await expect(chip(page, 'b')).toBeVisible();
  await expect(page.locator('.view.past')).toBeVisible();

  // Before the edit, Alpha had its first description.
  await page.keyboard.press('ArrowLeft');
  await expect(chip(page, 'a')).toContainText('Alpha');
  await expect(chip(page, 'a')).not.toContainText('longer');
  await page.keyboard.press('ArrowLeft');
  await expect(title(page)).toHaveText('Track November');
  await expect(chip(page, 'a')).toHaveCount(0);

  // Undoing the November change brings the view to November, where it happened.
  await page.keyboard.press('Home');
  await expect(position(page)).toHaveText('0 / 4');
  await expect(title(page)).toHaveText('Before the first change');
  await expect(page.getByTestId('range-title')).toContainText('November');
  await expect(chip(page, 'nov')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(chip(page, 'nov')).toBeVisible();

  // Other views show the same version: the table at "Edit entry" has both December entries.
  await page.keyboard.press('End');
  await expect(page.getByTestId('range-title')).toContainText('December');
  await page.keyboard.press('ArrowLeft');
  await expect(position(page)).toHaveText('3 / 4');
  await page.keyboard.press('4');
  await expect(page.locator('.tv-footer')).toContainText('2 entries');

  // Editing waits until you're back at now.
  await page.keyboard.press('c');
  await expect(page.getByTestId('toast').first()).toContainText('earlier version');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Restore it: Beta comes back, as one more change at the end.
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await expect(position(page)).toHaveText('5 / 5');
  await expect(title(page)).toContainText('Now · Restore version from');
  await settled(page);
  const restored = (await snapshot(request)).entries.map((e) => e.description).sort();
  expect(restored).toEqual(['Alpha (longer)', 'Beta', 'nov']);
  await expect(page.locator('.tv-footer')).toContainText('2 entries');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('play runs through the changes; drag the scrub bar to any point', async ({
  page,
  request,
}) => {
  await history(request);
  await open(page, 'week');
  await page.keyboard.press('h');
  await expect(position(page)).toHaveText('4 / 4');

  await page.getByRole('button', { name: 'Play changes' }).click();
  await expect(position(page)).toHaveText(/^[0-2] \/ 4$/);
  await expect(position(page)).toHaveText('4 / 4', { timeout: 6000 });
  await expect(page.getByRole('button', { name: 'Play changes' })).toBeVisible();

  const bar = (await page.locator('.changes-bar').boundingBox())!;
  await page.mouse.move(bar.x + 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await expect(position(page)).toHaveText('0 / 4');
  await page.mouse.move(bar.x + bar.width * 0.5, bar.y + bar.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(position(page)).toHaveText('2 / 4');
  await expect(title(page)).toHaveText('Paste 2 rows');
  await expect(chip(page, 'b')).toBeVisible();

  // Changes made while the panel is open at now show up at its end.
  await page.getByRole('button', { name: /^Now/ }).click();
  await expect(position(page)).toHaveText('4 / 4');
  await page.keyboard.press('h');
  await expect(panel(page)).toHaveCount(0);
});

test('changes made in the app are recorded with what was done', async ({ page, request }) => {
  await open(page, 'week');
  await page.keyboard.press('c');
  await page.keyboard.type('2 Planning');
  await page.keyboard.press('Enter');
  await settled(page);
  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(position(page)).toHaveText('1 / 1');
  await expect(title(page)).toHaveText(/^Now · /);
  const log = (await (await request.get('/api/history')).json()) as {
    events: { label: string; records: { kind: string; after: { description: string } }[] }[];
  };
  expect(log.events).toHaveLength(1);
  expect(log.events[0].label).not.toBe('');
  expect(log.events[0].records).toMatchObject([
    { kind: 'entry', after: { description: 'Planning' } },
  ]);
});
