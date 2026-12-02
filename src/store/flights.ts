/** Cards flying into the sidebar: shows where entries went when a project filter hides them. */

import { createStore } from './createStore.ts';

export interface FlightCard {
  label: string;
  meta: string;
  color: string;
  /** Sidebar row to fly into: a project id, `''` for "No project". */
  projectId: string;
}

export interface Flight {
  id: number;
  from: { x: number; y: number };
  cards: FlightCard[];
}

export const flights = createStore<{ items: Flight[] }>({ items: [] });

let nextId = 1;

export function launch(from: Flight['from'], cards: FlightCard[]): void {
  flights.set((s) => ({ items: [...s.items, { id: nextId++, from, cards }] }));
}

export function land(id: number): void {
  flights.set((s) => ({ items: s.items.filter((f) => f.id !== id) }));
}
