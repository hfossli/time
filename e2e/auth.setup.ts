import { expect, test as setup } from '@playwright/test';
import { STORAGE_STATE } from '../playwright.config.ts';
import { E2E_ACCOUNT } from './helpers.ts';

/** Every other test runs signed in as the e2e account (its cookie is saved for them). */
setup('sign up the e2e account', async ({ request }) => {
  const signup = await request.post('/api/auth/signup', { data: E2E_ACCOUNT });
  if (!signup.ok()) {
    // The server outlived an earlier run: sign in instead.
    const login = await request.post('/api/auth/login', { data: E2E_ACCOUNT });
    expect(login.ok(), await login.text()).toBe(true);
  }
  await request.storageState({ path: STORAGE_STATE });
});
