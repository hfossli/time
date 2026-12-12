/**
 * Who is signed in (`['me']`), and signing in, up and out.
 *
 * Everything else in the client is one Account's data. Switching Accounts must leave nothing of the
 * previous one behind — cached data, undo history, open dialogs — so signing out reloads the page, and
 * signing in after a Session ended under us does too.
 */

import { queryOptions, useQuery } from '@tanstack/react-query';
import type { Account, Me } from '../../shared/types.ts';
import { api, onSignedOut } from './api.ts';
import { queryClient } from './data.ts';

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: api.me,
  staleTime: Infinity,
});

export const useMe = () => useQuery(meQuery);

/** The signed-in Account (only call where there is one: inside the signed-in app). */
export const useAccount = (): Account | null => useQuery(meQuery).data?.account ?? null;

/** Whether this page has shown an Account's data (then signing in again starts from a fresh page). */
let hadData = false;

const setAccount = (account: Account | null) =>
  queryClient.setQueryData<Me>(meQuery.queryKey, (me) => ({
    signup: me?.signup ?? false,
    account,
  }));

// The server ended the Session: show the sign-in screen (the data stays behind it until reload).
onSignedOut(() => {
  if (queryClient.getQueryData<Me>(meQuery.queryKey)?.account) {
    hadData = true;
    setAccount(null);
  }
});

function signedIn(account: Account) {
  if (hadData) {
    location.reload();
    return;
  }
  setAccount(account);
}

export async function signIn(email: string, password: string): Promise<void> {
  signedIn(await api.signIn({ email, password }));
}

export async function signUp(email: string, password: string): Promise<void> {
  signedIn(await api.signUp({ email, password }));
}

export async function signOut(): Promise<void> {
  await api.signOut().catch(() => {});
  location.reload();
}

export async function changeEmail(email: string, password: string): Promise<Account> {
  const account = await api.changeEmail({ email, password });
  setAccount(account);
  return account;
}

export async function deleteAccount(password: string): Promise<void> {
  await api.deleteAccount({ password });
  location.reload();
}

/** The signed-in Account with how many Sessions it has (the Account dialog). */
export const accountQuery = queryOptions({ queryKey: ['account'], queryFn: api.account });

/** Changes the password; the other Sessions are signed out. Returns how many. */
export async function changePassword(password: string, newPassword: string): Promise<number> {
  const { ended } = await api.changePassword({ password, newPassword });
  void queryClient.invalidateQueries({ queryKey: accountQuery.queryKey });
  return ended;
}

/** Signs out everywhere but here. Returns how many Sessions ended. */
export async function signOutOthers(): Promise<number> {
  const { ended } = await api.signOutOthers();
  void queryClient.invalidateQueries({ queryKey: accountQuery.queryKey });
  return ended;
}
