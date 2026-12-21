import { type CDPSession, expect, type Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { NOW, seed } from './helpers.ts';

// Every test here starts signed out, in a browser of its own.
test.use({ storageState: { cookies: [], origins: [] } });

/** A fresh email for each account, as the server keeps accounts for the whole run. */
const unique = (name: string) =>
  `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function openSignedOut(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Sign in|Create your account/ })).toBeVisible();
}

async function signUp(page: Page, email: string, password = 'a good password') {
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.locator('.view')).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Account' })
    .getByRole('button', { name: 'Sign out' })
    .click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

/** A passkey authenticator built into the browser (Chrome's virtual authenticator). */
async function addAuthenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, id: authenticatorId };
}

/**
 * No passkeys in the email field's autofill: Chrome's virtual authenticator would otherwise pick one
 * there by itself as soon as the sign-in page opens (see the autofill test).
 */
const noPasskeyAutofill = (page: Page) =>
  page.addInitScript(() => {
    if (window.PublicKeyCredential)
      window.PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });

test('sign up, sign out, and sign in again with the password', async ({ page }) => {
  const email = unique('ada');
  await openSignedOut(page);
  await signUp(page, email);
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);

  await signOut(page);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');

  await page.getByLabel('Password').fill('a good password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.view')).toBeVisible();
  await page.reload();
  await expect(page.locator('.view')).toBeVisible(); // the session survives a reload
});

test('explains what’s wrong with a new account', async ({ page }) => {
  await openSignedOut(page);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(unique('bob'));
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Use at least 8 characters for the password');
});

test('every account has its own hours', async ({ browser }) => {
  const ada = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  const bob = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  for (const [page, name] of [
    [ada, 'ada'],
    [bob, 'bob'],
  ] as const) {
    await openSignedOut(page);
    await signUp(page, unique(name));
  }
  await seed(ada.request);
  await ada.reload();
  await expect(ada.locator('.view [data-entry-id]').first()).toBeVisible();
  await bob.reload();
  await expect(bob.locator('.view')).toBeVisible();
  await expect(bob.locator('.view [data-entry-id]')).toHaveCount(0);
  await expect(bob.locator('.project-row', { hasText: 'Acme redesign' })).toHaveCount(0);
  await ada.close();
  await bob.close();
});

test('add a passkey, then sign in with it', async ({ page }) => {
  await noPasskeyAutofill(page);
  const { cdp, id } = await addAuthenticator(page);
  const email = unique('pat');
  await openSignedOut(page);
  await signUp(page, email);

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await account.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(account.getByRole('status')).toHaveText('Passkey added.');
  await expect(account.getByTestId('passkey')).toHaveCount(1);
  await expect(account.getByTestId('passkey')).toContainText('Chrome on');
  expect(
    (await cdp.send('WebAuthn.getCredentials', { authenticatorId: id })).credentials,
  ).toHaveLength(1);

  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.locator('.view')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);

  // Removing it asks first; the password still works.
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await account.getByRole('button', { name: /^Remove Chrome on/ }).click();
  await page.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(account.getByTestId('passkey')).toHaveCount(0);
});

test('passkeys are offered in the email field’s autofill', async ({ page }) => {
  await addAuthenticator(page);
  const email = unique('auto');
  await openSignedOut(page);
  await signUp(page, email);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await account.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(account.getByTestId('passkey')).toHaveCount(1);
  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(account).toHaveCount(0); // signing out reloads the page
  // The sign-in page offers the passkey in autofill; the virtual authenticator picks it at once.
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);
});

test('create an account with a passkey instead of a password', async ({ page }) => {
  await noPasskeyAutofill(page);
  await addAuthenticator(page);
  const email = unique('key');
  await openSignedOut(page);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Create account with a passkey' }).click();
  await expect(page.locator('.view')).toBeVisible();

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await expect(account).toContainText('No password: you sign in with a passkey.');
  // The only way in can't be removed until there's a password.
  await account.getByRole('button', { name: /^Remove / }).click();
  await page.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(account.getByRole('alert')).toContainText('Set a password first');
  await account.getByRole('button', { name: 'Set a password' }).click();
  await account.getByLabel('New password').fill('now with a password');
  await account.getByRole('button', { name: 'Save password' }).click();
  await expect(account.getByRole('status')).toHaveText(
    'Password saved. Other browsers were signed out.',
  );

  await account.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('now with a password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.view')).toBeVisible();
});

test('download a copy of an account and import it into another', async ({ page }) => {
  await openSignedOut(page);
  await signUp(page, unique('old'));
  await seed(page.request);
  await page.reload();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await expect(account.getByRole('button', { name: 'Import a copy…' })).toHaveCount(0); // not empty
  const download = page.waitForEvent('download');
  await account.getByRole('button', { name: 'Download a copy' }).click();
  const file = await (await download).path();
  const exported = JSON.parse(readFileSync(file, 'utf8')) as {
    entries: unknown[];
    projects: unknown[];
  };
  expect(exported.entries.length).toBeGreaterThan(10);

  await account.getByRole('button', { name: 'Sign out' }).click();
  await signUp(page, unique('new'));
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await account.getByTestId('import-file').setInputFiles(file);
  await expect(account.getByRole('status')).toHaveText(
    new RegExp(
      `^Imported ${exported.entries.length} entries, ${exported.projects.length} projects`,
    ),
  );
  await account.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.project-row', { hasText: 'Acme redesign' })).toBeVisible();
});

test('when the session ends, the sign-in page comes back', async ({ page, context }) => {
  await openSignedOut(page);
  await signUp(page, unique('gone'));
  await context.clearCookies();
  await page.keyboard.press('h'); // Changes: loads the change log from the server
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('delete an account with all its hours', async ({ page }) => {
  const email = unique('bye');
  await openSignedOut(page);
  await signUp(page, email);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await account.getByRole('button', { name: 'Delete account…' }).click();
  const confirm = account.getByRole('button', { name: 'Delete account and hours' });
  await expect(confirm).toBeDisabled();
  await account.getByLabel('Type your email to confirm').fill(email);
  await confirm.click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a good password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
});
