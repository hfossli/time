/**
 * When new (or edited) entries end up in a project that's switched off in the sidebar, they vanish from
 * view. Explain it: cards glide into the project's row in the sidebar, and a toast offers to show it.
 */

import { entryDuration, isMissingDuration } from './lib/entry.ts';
import { hiddenByFilter, projectKey } from './lib/filter.ts';
import { formatDuration } from './lib/time.ts';
import { onCommit } from './store/data.ts';
import { launch } from './store/flights.ts';
import { toast } from './store/toasts.ts';
import { setProjectShown, ui } from './store/ui.ts';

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
    const hidden = hiddenByFilter(change, before, ui.get().hiddenProjects);
    if (hidden.length === 0) return;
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

    const targets = [...new Set(hidden.map(projectKey))];
    const what = hidden.length === 1 ? 'Entry' : `${hidden.length} entries`;
    const names = targets.map((k) => nameOf(k || null));
    const where = targets.length === 1 ? ` in ${names[0]}` : '';
    const off = targets.length === 1 ? `${names[0]} is` : `${names.join(' and ')} are`;
    toast(`${what}${where} — hidden: ${off} switched off in the sidebar`, {
      tone: 'notice',
      action: {
        label: targets.length === 1 ? `Show ${names[0]}` : 'Show them',
        run: () => targets.forEach((k) => setProjectShown(k, true)),
      },
    });
  });
  return () => {
    stop();
    window.removeEventListener('pointerdown', onPointer, true);
  };
}
