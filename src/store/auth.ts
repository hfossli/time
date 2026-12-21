/**
 * Who is signed in (`['me']` query) and the account actions: signing in with a code or link sent by
 * email (which makes the account the first time) or a passkey (@simplewebauthn/browser), signing out,
 * the account's passkeys, and moving its hours (export / import). The app is only shown with an
 * account (`Root` in App.tsx); a 401 from any data call brings back the sign-in page.
 */

import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import { queryOptions, useQuery } from '@tanstack/react-query';
import type { Account, Me } from '../../shared/types.ts';
import { dayKey } from '../lib/time.ts';
import { api, onUnauthorized } from './api.ts';
import { confirmAction } from './confirm.ts';
import { queryClient } from './data.ts';
import { forgetLastUsed } from './memory.ts';
import { toast } from './toasts.ts';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The token of the sign-in link this page was opened with (`/#signin=…`), taken off the address. */
function takeLinkToken(): string | null {
  const match = /^#signin=([\w-]+)$/.exec(location.hash);
  if (!match) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return match[1];
}

let linkToken = takeLinkToken();
let linkProblem: string | null = null;

/** What went wrong with the sign-in link the page was opened with (for the sign-in page). */
export const signInLinkProblem = () => linkProblem;

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async () => {
    // Opened from the link in a sign-in email: sign in with it first.
    const token = linkToken;
    linkToken = null;
    if (token) {
      try {
        if ((await api.signInWithLink(token)).created) offerPasskeyLater();
      } catch (error) {
        linkProblem = message(error);
      }
    }
    return api.me();
  },
  staleTime: Infinity,
  retry: 2,
});

export const useMe = () => useQuery(meQuery);

/** The signed-in account (call only where there is one: inside the app). */
export function useAccount(): Account {
  const { data } = useMe();
  return data!.account!;
}

const setAccount = (account: Account | null): void => {
  queryClient.setQueryData<Me>(meQuery.queryKey, (me) => ({
    signup: me?.signup ?? true,
    existingData: account ? false : (me?.existingData ?? false),
    delivery: me?.delivery ?? 'email',
    account,
  }));
};

/** The app has been shown since the page loaded: its stores hold an account's data. */
let shown = false;
export const markAppShown = () => {
  shown = true;
};

onUnauthorized(() => {
  if (queryClient.getQueryData<Me>(meQuery.queryKey)?.account) setAccount(null);
});

/**
 * Shows the app for the account just signed in to. If the app was already up (the session ended
 * under it), the page starts over so nothing of before carries over.
 */
function signedIn(account: Account) {
  WebAuthnAbortService.cancelCeremony();
  linkProblem = null;
  if (shown) {
    location.reload();
    return;
  }
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  setAccount(account);
}

/** Sends a sign-in code and link to the email (signing in, or making the account). */
export async function sendCode(email: string): Promise<void> {
  await api.sendCode(email);
}

/** Signs in with the code from the email; the first time, that makes the account. */
export async function signInWithCode(email: string, code: string): Promise<void> {
  const { account, created } = await api.signInWithCode(email, code);
  if (created) offerPasskeyLater();
  signedIn(account);
}

const OFFER_PASSKEY = 'time:offer-passkey';

/** A new account: once the app is up, offer a passkey (kept across the reload `signedIn` may do). */
function offerPasskeyLater() {
  if (passkeysSupported()) sessionStorage.setItem(OFFER_PASSKEY, '1');
}

/** Right after making an account: would they like a passkey, to sign in without email next time? */
export async function offerPasskey(): Promise<void> {
  if (!sessionStorage.getItem(OFFER_PASSKEY)) return;
  sessionStorage.removeItem(OFFER_PASSKEY);
  const yes = await confirmAction({
    title: 'Add a passkey?',
    message:
      'Next time, sign in with your fingerprint, face or screen lock — no code by email needed.',
    confirmLabel: 'Add a passkey',
    cancelLabel: 'Not now',
    icon: 'passkey',
  });
  if (!yes) return;
  try {
    if (await addPasskey()) toast('Passkey added. You can sign in with it next time.');
  } catch (error) {
    toast(message(error), { tone: 'error' });
  }
}

export async function signOut(): Promise<void> {
  await api.logout();
  forgetLastUsed();
  location.reload();
}

/** Deletes the account and all its hours, then starts over on the sign-in page. */
export async function deleteAccount(email: string): Promise<void> {
  await api.deleteAccount(email);
  forgetLastUsed();
  location.reload();
}

export const passkeysSupported = () => browserSupportsWebAuthn();

/** What a cancelled or failed passkey prompt says, in a sentence (null: the person closed it). */
function passkeyProblem(error: unknown): string | null {
  const name = (error as { name?: string }).name;
  if (name === 'NotAllowedError' || name === 'AbortError') return null;
  return error instanceof Error ? error.message : String(error);
}

/** Runs a passkey prompt; resolves false when the person closed it. Server errors throw. */
async function ceremony<T>(prompt: () => Promise<T>, done: (result: T) => Promise<void>) {
  let result: T;
  try {
    result = await prompt();
  } catch (error) {
    const problem = passkeyProblem(error);
    if (problem === null) return false;
    throw new Error(problem, { cause: error });
  }
  await done(result);
  return true;
}

/** Signs in with a passkey (the browser lists the ones it has for this site). */
export async function signInWithPasskey(): Promise<boolean> {
  const { options } = await api.passkeyLoginOptions();
  return ceremony(
    () => startAuthentication({ optionsJSON: options }),
    async (response) => signedIn((await api.passkeyLogin(response)).account),
  );
}

/**
 * Offers passkeys in the email field's autofill while the sign-in page is open. Picking one signs
 * in. The offer itself fails quietly (a browser without passkeys, another prompt taking over); only
 * a passkey that was picked and then refused is reported. Returns a function that stops offering.
 */
export function offerPasskeyAutofill(onError: (message: string) => void): () => void {
  let stopped = false;
  void (async () => {
    if (!(await browserSupportsWebAuthnAutofill())) return;
    const { options } = await api.passkeyLoginOptions();
    if (stopped) return;
    const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: true });
    try {
      signedIn((await api.passkeyLogin(response)).account);
    } catch (error) {
      if (!stopped) onError(message(error));
    }
  })().catch(() => {});
  return () => {
    stopped = true;
  };
}

/** Adds a passkey to the signed-in account. */
export async function addPasskey(): Promise<boolean> {
  const { options } = await api.passkeyAddOptions();
  return ceremony(
    () => startRegistration({ optionsJSON: options }),
    async (response) => setAccount((await api.passkeyAdd(response)).account),
  );
}

export async function renamePasskey(id: string, name: string): Promise<void> {
  setAccount((await api.renamePasskey(id, name)).account);
}

export async function removePasskey(id: string): Promise<void> {
  setAccount((await api.deletePasskey(id)).account);
}

/** Downloads everything in the account as `time-<email>-<day>.json`. */
export async function downloadExport(email: string): Promise<void> {
  const data = await api.exportAccount();
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `time-${email.replace(/@.*/, '')}-${dayKey(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Reads an export file into this (empty) account, then shows it. */
export async function importExport(file: File) {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} isn’t a Time export (.json)`);
  }
  const result = await api.importAccount(data);
  await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  return result;
}
