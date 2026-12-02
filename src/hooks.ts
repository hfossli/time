import { useEffect, useMemo, useState } from 'react';
import type { Entry, Project } from '../shared/types.ts';
import { byTime, isRunning, type RunningEntry } from './lib/entry.ts';
import { overlaps } from './lib/stats.ts';
import type { Range } from './lib/time.ts';
import { useData } from './store/data.ts';
import { useUi } from './store/ui.ts';

/** Current time, re-rendering every `intervalMs`. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useRunning(): RunningEntry | null {
  const entries = useData((s) => s.entries);
  return useMemo(() => {
    for (const e of entries.values()) if (isRunning(e)) return e;
    return null;
  }, [entries]);
}

/** Entries overlapping `range` (or all), honoring the sidebar project filter. Sorted by start. */
export function useEntriesIn(range: Range | null, now: number): Entry[] {
  const entries = useData((s) => s.entries);
  const filter = useUi((s) => s.projectFilter);
  const from = range?.from.getTime() ?? -Infinity;
  const to = range?.to.getTime() ?? Infinity;
  return useMemo(() => {
    const list: Entry[] = [];
    for (const e of entries.values()) {
      if (filter !== null && (e.projectId ?? '') !== filter) continue;
      if (overlaps(e, from, to, now)) list.push(e);
    }
    return list.sort(byTime);
  }, [entries, filter, from, to, now]);
}

export function useProjectList(includeArchived = false): Project[] {
  const projects = useData((s) => s.projects);
  return useMemo(
    () =>
      [...projects.values()]
        .filter((p) => includeArchived || !p.archived)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [projects, includeArchived],
  );
}

export function useElementSize<T extends HTMLElement>(ref: React.RefObject<T | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** An element's width, following resizes (and the element being swapped or appearing later). */
export function useWidth(el: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return width;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}
