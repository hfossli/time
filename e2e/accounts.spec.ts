import { type CDPSession, expect, type Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mailTo, NOW, seed } from './helpers.ts';

// Every test here starts signed out, in a browser of its own.
test.use({ storageState: { cookies: [], origins: [] } });

/** A fresh email for each account, as the server keeps accounts for the whole run. */
const unique = (name: string) =>
  `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function openSignedOut(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

/** Asks for a code on the sign-in page and types it in from the email. */
async function signInWithCode(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.getByLabel('Code').fill((await mailTo(page.request, email)).code);
  await expect(page.locator('.view')).toBeVisible();
}

/** Makes an account with a code by email; the passkey it's then offered is turned down (or added). */
async function signUp(page: Page, email: string, { passkey = false } = {}) {
  await signInWithCode(page, email);
  const offer = page.getByRole('dialog', { name: 'Add a passkey?' });
  await offer.getByRole('button', { name: passkey ? 'Add a passkey' : 'Not now' }).click();
  await expect(offer).toHaveCount(0);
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

test('make an account with a code by email, sign out, and sign in again', async ({ page }) => {
  const email = unique('ada');
  await openSignedOut(page);
  await expect(page.getByText('New here? The code makes your account.')).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(`We sent a code to ${email}.`)).toBeVisible();
  const first = await mailTo(page.request, email);
  expect(first.text).toContain('create your Time account');

  // A wrong code, then a new one: either code works.
  await page.getByLabel('Code').fill(first.code === '000000' ? '111111' : '000000');
  await expect(page.getByRole('alert')).toHaveText('That code isn’t right, or it has expired');
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByRole('status')).toHaveText('A new code is on its way.');
  await page.getByLabel('Code').fill(first.code);
  await expect(page.locator('.view')).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Add a passkey?' })
    .getByRole('button', { name: 'Not now' })
    .click();
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);

  await signOut(page);
  await page.getByLabel('Email').fill('someone-else@example.com');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await page.getByRole('button', { name: 'Use another email' }).click();
  await signInWithCode(page, email);
  expect((await mailTo(page.request, email)).text).toContain('sign in to Time');
  await expect(page.getByRole('dialog', { name: 'Add a passkey?' })).toHaveCount(0); // only once
  await page.reload();
  await expect(page.locator('.view')).toBeVisible(); // the session survives a reload
});

test('sign in with the link in the email, on another device too', async ({ page, browser }) => {
  const email = unique('link');
  await openSignedOut(page);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const { link } = await mailTo(page.request, email);

  const phone = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await phone.clock.setFixedTime(NOW);
  await phone.goto(link);
  await phone
    .getByRole('dialog', { name: 'Add a passkey?' })
    .getByRole('button', { name: 'Not now' })
    .click();
  await expect(phone.getByRole('button', { name: 'Account', exact: true })).toContainText(email);
  expect(new URL(phone.url()).hash).toBe(''); // the token is taken off the address

  // A link works once.
  const later = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await later.goto(link);
  await expect(later.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(later.getByRole('alert')).toHaveText(
    'That sign-in link has expired or was used already — ask for a new code',
  );
  await phone.close();
  await later.close();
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

test('a new account is offered a passkey, then signs in with it', async ({ page }) => {
  await noPasskeyAutofill(page);
  const { cdp, id } = await addAuthenticator(page);
  const email = unique('pat');
  await openSignedOut(page);
  await signUp(page, email, { passkey: true });
  await expect(page.getByText('Passkey added. You can sign in with it next time.')).toBeVisible();
  expect(
    (await cdp.send('WebAuthn.getCredentials', { authenticatorId: id })).credentials,
  ).toHaveLength(1);

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await expect(account.getByTestId('passkey')).toHaveCount(1);
  await expect(account.getByTestId('passkey')).toContainText('Chrome on');
  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.locator('.view')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);

  // Any passkey can go (asking first): a code by email still signs in.
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await account.getByRole('button', { name: /^Remove Chrome on/ }).click();
  await page.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(account.getByTestId('passkey')).toHaveCount(0);
  await expect(account.getByRole('status')).toHaveText('Passkey removed.');
});

test('add a passkey from the account dialog', async ({ page }) => {
  await noPasskeyAutofill(page);
  await addAuthenticator(page);
  await openSignedOut(page);
  await signUp(page, unique('later'));
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await expect(account.getByRole('region', { name: 'Password' })).toHaveCount(0);
  await account.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(account.getByRole('status')).toHaveText('Passkey added.');
  await expect(account.getByTestId('passkey')).toHaveCount(1);
});

test('passkeys are offered in the email field’s autofill', async ({ page }) => {
  await addAuthenticator(page);
  const email = unique('auto');
  await openSignedOut(page);
  await signUp(page, email, { passkey: true });
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account' });
  await expect(account.getByTestId('passkey')).toHaveCount(1);
  await account.getByRole('button', { name: 'Sign out' }).click();
  await expect(account).toHaveCount(0); // signing out reloads the page
  // The sign-in page offers the passkey in autofill; the virtual authenticator picks it at once.
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toContainText(email);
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
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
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
  // The account is gone: a code to its email would make a new one.
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  expect((await mailTo(page.request, email)).text).toContain('create your Time account');
});
