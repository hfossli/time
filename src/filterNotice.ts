/**
 * When the sidebar's project filter is on and new (or edited) entries end up in another project, they
 * vanish from view. Explain it: cards glide into the project's row in the sidebar, and a toast offers to
 * clear the filter.
 */

import { entryDuration, isMissingDuration } from './lib/entry.ts';
import { hiddenByFilter } from './lib/filter.ts';
import { formatDuration } from './lib/time.ts';
import { onCommit } from './store/data.ts';
import { launch } from './store/flights.ts';
import { toast } from './store/toasts.ts';
import { ui } from './store/ui.ts';

let pointer: { x: number; y: number } | null = null;

/** Where the cards start: the open dialog, else where the user last clicked, else the view. */
function origin(): { x: number; y: number } {
  const dialog = document.querySelector('.dialog')?.getBoundingClientRect();
  if (dialog) return { x: dialog.left + dialog.width / 2, y: dialog.top + dialog.height / 2 };
  if (pointer) return pointer;
  const view = document.querySelector('.view')?.getBoundingClientRect();
  return view
    ? { x: view.left + view.width / 2, y: view.top + view.height / 3 }
    : { x: innerWidth / 2, y: innerHeight / 2 };
}

export function watchFilter(): () => void {
  const onPointer = (e: PointerEvent) => (pointer = { x: e.clientX, y: e.clientY });
  window.addEventListener('pointerdown', onPointer, true);
  const stop = onCommit((change, before) => {
    const filter = ui.get().projectFilter;
    const hidden = hiddenByFilter(change, before, filter);
    if (hidden.length === 0 || filter === null) return;
    const projects = before.projects;
    const nameOf = (id: string | null) =>
      id ? (projects.get(id)?.name ?? 'a new project') : 'No project';
    const now = Date.now();

    launch(
      origin(),
      hidden.slice(0, 4).map((e) => ({
        label: e.description || nameOf(e.projectId),
        meta: isMissingDuration(e) ? '' : formatDuration(entryDuration(e, now), 'short'),
        color: (e.projectId && projects.get(e.projectId)?.color) || '#8a8f98',
        projectId: e.projectId ?? '',
      })),
    );

    const targets = new Set(hidden.map((e) => e.projectId ?? ''));
    const what = hidden.length === 1 ? 'Entry' : `${hidden.length} entries`;
    const where = targets.size === 1 ? ` in ${nameOf(hidden[0].projectId)}` : '';
    toast(`${what}${where} — hidden while the “${nameOf(filter || null)}” filter is on`, {
      tone: 'notice',
      action: { label: 'Clear filter', run: () => ui.set({ projectFilter: null }) },
    });
  });
  return () => {
    stop();
    window.removeEventListener('pointerdown', onPointer, true);
  };
}
