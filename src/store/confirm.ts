/** A promise-based confirmation dialog: `if (await confirmAction({...})) …`. */

import { createStore } from './createStore.ts';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  /** The other button (default: Cancel). */
  cancelLabel?: string;
  /** The picture above the title (default: an open lock). */
  icon?: 'unlock' | 'restore' | 'edit' | 'remove' | 'passkey';
  resolve: (ok: boolean) => void;
}

export const confirmStore = createStore<{ request: ConfirmRequest | null }>({ request: null });

export function confirmAction(options: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  confirmStore.get().request?.resolve(false);
  return new Promise((resolve) => confirmStore.set({ request: { ...options, resolve } }));
}

export function answerConfirm(ok: boolean): void {
  const request = confirmStore.get().request;
  confirmStore.set({ request: null });
  request?.resolve(ok);
}
