/** The right-click menu: where it is, what it offers, and which entry/note it's about. */

import type { LucideIcon } from 'lucide-react';
import { createStore } from './createStore.ts';

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

export interface OpenMenu {
  x: number;
  y: number;
  items: MenuItem[];
  /** Ids of the entries or notes the menu is for (highlighted while open). */
  targets: string[];
}

export const menu = createStore<{ open: OpenMenu | null }>({ open: null });

export function openMenu(
  event: { clientX: number; clientY: number; preventDefault?: () => void },
  items: MenuItem[],
  targets: string[] = [],
): void {
  event.preventDefault?.();
  menu.set({ open: { x: event.clientX, y: event.clientY, items, targets } });
}

export const closeMenu = () => menu.set({ open: null });

const NONE: string[] = [];
export const useMenuTargets = () => menu.use((s) => s.open?.targets ?? NONE);
