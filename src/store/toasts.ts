import { createStore } from './createStore.ts';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error' | 'notice';
  /** Show an "Undo" button. */
  undo: boolean;
  /** Another button, e.g. "Clear filter". */
  action: ToastAction | null;
}

export const toasts = createStore<{ items: Toast[] }>({ items: [] });

let nextId = 1;

export function toast(
  message: string,
  options: { tone?: Toast['tone']; undo?: boolean; action?: ToastAction; ms?: number } = {},
): void {
  const item: Toast = {
    id: nextId++,
    message,
    tone: options.tone ?? 'info',
    undo: options.undo ?? false,
    action: options.action ?? null,
  };
  toasts.set((s) => ({ items: [...s.items.slice(-3), item] }));
  const ms = options.ms ?? (options.tone === 'error' ? 8000 : options.action ? 8000 : 5000);
  setTimeout(() => dismissToast(item.id), ms);
}

export function dismissToast(id: number): void {
  toasts.set((s) => ({ items: s.items.filter((t) => t.id !== id) }));
}
