import { expect, type Page, test } from '@playwright/test';
import { open, resetDb, settled, snapshot } from './helpers.ts';

test.beforeEach(async ({ request }) => resetDb(request));

const title = (page: Page) => page.getByTestId('range-title');

/**
 * A quick burst of wheel notches at the pointer, all sent in one go: Playwright's own `mouse.wheel`
 * calls can be far apart on a busy machine, which would (correctly) count as separate bursts.
 */
async function burst(page: Page, notches: number, deltaY = 100, shiftKey = false) {
  await page.evaluate(
    (b) => {
      const target = document.elementFromPoint(b.x, b.y) ?? document.body;
      for (let i = 0; i < b.notches; i++)
        target.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: b.deltaY,
            shiftKey: b.shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        );
    },
    { notches, deltaY, shiftKey, ...(await pointer(page)) },
  );
}

interface TestWindow {
  testPointer: { x: number; y: number };
}

/** Where the test last moved the mouse (kept in the page by a listener). */
async function pointer(page: Page) {
  return page.evaluate(() => (window as unknown as TestWindow).testPointer);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as TestWindow).testPointer = { x: 0, y: 0 };
    addEventListener('mousemove', (e) => {
      (window as unknown as TestWindow).testPointer = { x: e.clientX, y: e.clientY };
    });
  });
});

test('scrolling in the month view slides to the next/previous month — one per gesture', async ({
  page,
}) => {
  await open(page, 'month');
  await expect(title(page)).toContainText('December');
  const grid = (await page.getByTestId('month-grid').boundingBox())!;
  await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2);

  // Ten quick notches during one animation → one month.
  await burst(page, 10);
  await expect(title(page)).toContainText('January');
  await expect(page.locator('.page-ghost > *')).toHaveCount(0); // the slide finished and cleaned up
  await page.waitForTimeout(400);
  await expect(title(page)).toContainText('January');

  // A new gesture after a pause goes back.
  await page.mouse.wheel(0, -120);
  await expect(title(page)).toContainText('December');
});

test('Shift + scroll in the week and day views steps weeks and days; plain scroll scrolls hours', async ({
  page,
}) => {
  await open(page, 'week');
  await expect(title(page)).toContainText('30 Nov – 6 Dec');
  const scroll = page.locator('.tg-scroll');
  const grid = (await scroll.boundingBox())!;
  await page.mouse.move(grid.x + 200, grid.y + 200);

  const before = await scroll.evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
  await expect(title(page)).toContainText('30 Nov – 6 Dec');

  await burst(page, 6, 100, true);
  await expect(title(page)).toContainText('December 7–13');

  await page.keyboard.press('3');
  await expect(title(page)).toContainText('Wednesday 9 December');
  await page.mouse.move(grid.x + 200, grid.y + 200);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Shift');
  await expect(title(page)).toContainText('Tuesday 8 December');
});

test('hold Shift and scroll to keep collecting days in the next month', async ({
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
  await page.keyboard.down('Shift');
  await drag('2026-12-28', '2026-12-31');
  await page.mouse.wheel(0, 120);
  await expect(title(page)).toContainText('January');
  await expect(page.locator('.mv-cell.selected')).toHaveCount(4); // Dec 28–31 are in January's first row too
  await drag('2027-01-04', '2027-01-06');
  await expect(page.getByTestId('pick-hint')).toContainText('7 days selected');
  await page.keyboard.up('Shift');

  await expect(page.getByRole('dialog').getByTestId('slot')).toHaveCount(7);
  await page.keyboard.type('7.5 Christmas break');
  await page.keyboard.press('Enter');
  await settled(page);
  expect((await snapshot(request)).entries.map((e) => e.day).sort()).toEqual([
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-04',
    '2027-01-05',
    '2027-01-06',
  ]);
});

test('two quick bursts of scrolling move two months', async ({ page }) => {
  await open(page, 'month');
  const grid = (await page.getByTestId('month-grid').boundingBox())!;
  await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2);
  await burst(page, 4);
  await page.waitForTimeout(150);
  await burst(page, 4);
  await expect(title(page)).toContainText('February');
});

test('after a burst, a single scroll still moves — either way', async ({ page }) => {
  await open(page, 'month');
  const grid = (await page.getByTestId('month-grid').boundingBox())!;
  await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height / 2);
  await burst(page, 8);
  await expect(title(page)).toContainText('January');
  await page.waitForTimeout(150);
  await page.mouse.wheel(0, -100);
  await expect(title(page)).toContainText('December');
  await page.waitForTimeout(150);
  await page.mouse.wheel(0, 100);
  await expect(title(page)).toContainText('January');
});
