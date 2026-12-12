import { expect, type Page, test } from '@playwright/test';
import { NOW, open, resetDb, seed, settled, USER } from './helpers.ts';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
  await seed(request); // USER's data
});

const signInPage = async (page: Page) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to Time' })).toBeVisible();
};

const fillAndSubmit = async (page: Page, email: string, password: string, button: string) => {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: button, exact: true }).click();
};

test('signed out, Time asks you to sign in; a wrong password says so', async ({ page }) => {
  await signInPage(page);
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await fillAndSubmit(page, USER.email, 'not my password', 'Sign in');
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');

  await page.getByLabel('Password').fill(USER.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.view')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(
    USER.email,
  );
  await expect(page.locator('.sidebar').getByLabel('Acme redesign', { exact: true })).toBeVisible();

  // The Session survives a reload.
  await page.reload();
  await expect(page.locator('.view')).toBeVisible();
});

test("a new account starts empty and can't see anyone else's time", async ({ page }) => {
  await signInPage(page);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await fillAndSubmit(page, 'new@example.com', 'short', 'Create account');
  await expect(page.getByRole('alert')).toHaveText('Use at least 8 characters for the password');
  await fillAndSubmit(page, USER.email, 'long enough password', 'Create account');
  await expect(page.getByRole('alert')).toHaveText('There is already an account with that email');

  await fillAndSubmit(page, 'new@example.com', 'long enough password', 'Create account');
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(
    'new@example.com',
  );
  await expect(page.locator('.view')).toBeVisible();
  await expect(page.getByText('Loading…')).toHaveCount(0);
  await expect(page.locator('.sidebar').getByLabel('Acme redesign', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator('.mv-event')).toHaveCount(0);
});

test('change your password, sign out, sign in with the new one', async ({ page, browser }) => {
  // Also signed in on another device (and the test's own API client, which made the account).
  const other = await browser.newContext();
  const phone = await other.newPage();
  await phone.request.post('/api/auth/signin', { data: USER });
  expect((await phone.request.get('/api/snapshot')).ok()).toBe(true);

  await open(page, 'month');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Account' });
  await expect(dialog.getByTestId('account-email')).toHaveText(USER.email);
  await expect(dialog.getByTestId('other-sessions')).toContainText('2 other devices');

  await dialog.getByRole('button', { name: 'Change password' }).click();
  const form = dialog.getByRole('form', { name: 'Change password' });
  await form.getByLabel('Current password').fill('wrong');
  await form.getByLabel('New password').fill('a brand new password');
  await form.getByRole('button', { name: 'Save password' }).click();
  await expect(form.getByRole('alert')).toHaveText('That’s not your current password');
  await form.getByLabel('Current password').fill(USER.password);
  await form.getByRole('button', { name: 'Save password' }).click();
  await expect(
    page.getByText('Password changed. Your other sessions are signed out.'),
  ).toBeVisible();
  await expect(dialog.getByTestId('other-sessions')).toHaveText('Signed in only here');
  expect((await phone.request.get('/api/snapshot')).status()).toBe(401);
  await other.close();

  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Time' })).toBeVisible();
  await fillAndSubmit(page, USER.email, USER.password, 'Sign in');
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
  await fillAndSubmit(page, USER.email, 'a brand new password', 'Sign in');
  await expect(page.locator('.sidebar').getByLabel('Acme redesign', { exact: true })).toBeVisible();
});

test('signed out elsewhere: the next save brings up the sign-in page', async ({ page }) => {
  await open(page, 'month');
  await settled(page);
  // The Session ends (e.g. "Sign out other sessions" on another device).
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Globex');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sign in to Time' })).toBeVisible();

  // Signing in again starts afresh, with what the server has.
  await fillAndSubmit(page, USER.email, USER.password, 'Sign in');
  await expect(page.locator('.sidebar').getByLabel('Acme redesign', { exact: true })).toBeVisible();
  await expect(page.locator('.sidebar').getByLabel('Globex', { exact: true })).toHaveCount(0);
});

test('change your email, then delete the account', async ({ page }) => {
  await open(page, 'month');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Account' });

  await dialog.getByRole('button', { name: 'Change email' }).click();
  const emailForm = dialog.getByRole('form', { name: 'Change email' });
  await emailForm.getByLabel('New email').fill('renamed@example.com');
  await emailForm.getByLabel('Current password').fill(USER.password);
  await emailForm.getByRole('button', { name: 'Save email' }).click();
  await expect(dialog.getByTestId('account-email')).toHaveText('renamed@example.com');
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(
    'renamed@example.com',
  );

  await dialog.getByRole('button', { name: 'Delete account…' }).click();
  const deleteForm = dialog.getByRole('form', { name: 'Delete account' });
  await deleteForm.getByLabel('Password').fill(USER.password);
  await deleteForm.getByRole('button', { name: 'Delete my account and data' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Time' })).toBeVisible();
  await fillAndSubmit(page, 'renamed@example.com', USER.password, 'Sign in');
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
});
