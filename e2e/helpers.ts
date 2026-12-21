import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { sampleData } from '../server/sample.ts';
import type { Change, Snapshot } from '../shared/types.ts';

/** The account the tests run in (signed in to by e2e/auth.setup.ts). */
export const E2E_ACCOUNT = { email: 'e2e@example.com' };

/** The last sign-in email to an address (the server keeps them: TIME_TEST_MAIL=1). */
export async function mailTo(request: APIRequestContext, email: string) {
  const res = await request.get(`/api/auth/test-mail/${encodeURIComponent(email)}`);
  expect(res.ok(), await res.text()).toBe(true);
  const mail = (await res.json()) as { subject: string; text: string };
  return {
    ...mail,
    code: /\b(\d{6})\b/.exec(mail.text)![1],
    link: /https?:\/\/\S+#signin=[\w-]+/.exec(mail.text)![0],
  };
}

/** Wednesday 2 Dec 2026, 14:30 Oslo time. All tests run "at" this moment. */
export const NOW = new Date('2026-12-02T14:30:00+01:00');

export async function resetDb(request: APIRequestContext): Promise<void> {
  expect((await request.post('/api/reset')).ok()).toBe(true);
}

export async function seed(
  request: APIRequestContext,
  change: Change = sampleData(NOW),
): Promise<void> {
  const res = await request.post('/api/change', { data: change });
  expect(res.ok(), await res.text()).toBe(true);
}

export async function snapshot(request: APIRequestContext): Promise<Snapshot> {
  return (await (await request.get('/api/snapshot')).json()) as Snapshot;
}

/** Opens the app at NOW in the given view (persisted prefs are per test context). */
export async function open(
  page: Page,
  view: 'month' | 'week' | 'day' | 'table' | 'reports',
  theme: 'dark' | 'light' | 'pink' = 'dark',
) {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(
    // Only on first load, so preferences changed during the test survive a reload.
    ([v, t]) =>
      localStorage.getItem('time.prefs.v1') ??
      localStorage.setItem(
        'time.prefs.v1',
        // The table on this month (it starts on the year otherwise).
        JSON.stringify({
          view: v,
          theme: t,
          tablePeriod: { from: '2026-12-01', to: '2026-12-31' },
        }),
      ),
    [view, theme],
  );
  await page.goto('/');
  await expect(page.locator(`.view[data-view="${view}"]`)).toBeVisible();
  await expect(page.getByText('Loading…')).toHaveCount(0);
}

/**
 * Picks the table's or the report's period: opens the period picker from the title, does `pick` in
 * it, then shows what's picked.
 */
export async function pickPeriod(page: Page, pick: (picker: Locator) => Promise<unknown>) {
  await page.getByTestId('range-title').click();
  const dialog = page.getByRole('dialog', { name: /^Period for/ });
  await pick(dialog);
  await dialog.getByRole('button', { name: /^Show/ }).click();
  await expect(dialog).toHaveCount(0);
}

/** A preset of the period picker ("This year", "Last month", …). */
export const pickPreset = (page: Page, name: string) =>
  pickPeriod(page, (p) => p.getByRole('button', { name, exact: true }).click());

/** Puts text on the system clipboard and pastes it into the focused element with ⌘/Ctrl+V. */
export async function pasteText(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press('ControlOrMeta+V');
}

export async function readClipboard(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText());
}

/** Waits until every optimistic change has reached the server. */
export async function settled(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
}
