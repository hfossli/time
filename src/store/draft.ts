/**
 * What the open track dialog would save, for the views to draw behind it while you fill it in (the
 * selection doesn't vanish when the dialog opens, and editing the days grid moves the preview along).
 */

import type { NoteTime } from '../../shared/types.ts';
import { createStore } from './createStore.ts';

export interface DraftEntry {
  day: string;
  /** Epoch ms; null for time without a time of day. */
  start: number | null;
  /** Null while running (drawn up to now) or for untimed time. */
  end: number | null;
  /** Milliseconds; 0 when it hasn't been filled in yet. */
  duration: number;
}

export interface Draft {
  /** Entries the dialog would create (or the one it would change into). */
  entries: DraftEntry[];
  /** Days a private note would go on (note mode). */
  noteDays: string[];
  /** The note's time of day on those days; null for the whole day. */
  noteTime: NoteTime | null;
  /** What to call it in the preview: the description, the project or "New entry". */
  label: string;
  /** The project's color, if one is picked. */
  color: string | null;
  /** The entry or note being edited: hidden while its preview is shown. */
  replaces: string | null;
}

export const draft = createStore<{ preview: Draft | null }>({ preview: null });

export const useDraft = () => draft.use((s) => s.preview);

export const showDraft = (preview: Draft | null) => draft.set({ preview });
