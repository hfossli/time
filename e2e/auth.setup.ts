import { expect, test as setup } from '@playwright/test';
import { STORAGE_STATE } from '../playwright.config.ts';
import { E2E_ACCOUNT, mailTo } from './helpers.ts';

/** Every other test runs signed in as the e2e account (its cookie is saved for them). */
setup('sign in to the e2e account', async ({ request }) => {
  const { email } = E2E_ACCOUNT;
  expect((await request.post('/api/auth/email', { data: { email } })).ok()).toBe(true);
  const { code } = await mailTo(request, email);
  const signIn = await request.post('/api/auth/email/code', { data: { email, code } });
  expect(signIn.ok(), await signIn.text()).toBe(true);
  await request.storageState({ path: STORAGE_STATE });
});
