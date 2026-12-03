/**
 * Subscribed calendars (server/calendars.ts): the list, the events of what's on screen, and
 * subscribing, editing and removing. They're settings and read-only feeds, not tracked data, so they
 * don't go through `Change` (no undo, no change log, and the secret address stays off the log).
 */

import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Calendar, CalendarEvent } from '../../shared/types.ts';
import { dayKey } from '../lib/time.ts';
import { api } from './api.ts';
import { queryClient } from './data.ts';
import { toast } from './toasts.ts';

export const calendarsQuery = queryOptions({
  queryKey: ['calendars'],
  queryFn: () => api.calendars(),
  staleTime: 60_000,
});

const NONE: Calendar[] = [];
const NO_EVENTS: CalendarEvent[] = [];

export function useCalendars(): Calendar[] {
  return useQuery(calendarsQuery).data ?? NONE;
}

/** Events of the visible (not hidden) calendars on the days `[from, to)`; refetched every 5 min. */
export function useCalendarEvents(from: Date, to: Date): CalendarEvent[] {
  const calendars = useCalendars();
  const fromDay = dayKey(from);
  const toDay = dayKey(to);
  const { data } = useQuery({
    queryKey: ['calendar-events', fromDay, toDay],
    queryFn: () => api.calendarEvents(fromDay, toDay),
    enabled: calendars.length > 0,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  return useMemo(() => {
    const shown = new Set(calendars.filter((c) => !c.hidden).map((c) => c.id));
    if (!data || shown.size === 0) return NO_EVENTS;
    return data.filter((e) => shown.has(e.calendarId));
  }, [data, calendars]);
}

function reload(): void {
  void queryClient.invalidateQueries({ queryKey: calendarsQuery.queryKey });
  void queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
}

/** Subscribes (the server fetches the feed first; a bad address rejects with a readable message). */
export async function subscribeCalendar(input: {
  url: string;
  name?: string;
  color?: string;
}): Promise<Calendar> {
  const calendar = await api.addCalendar(input);
  reload();
  return calendar;
}

export async function saveCalendar(
  id: string,
  patch: { url?: string; name?: string; color?: string; hidden?: boolean },
): Promise<Calendar> {
  const calendar = await api.updateCalendar(id, patch);
  reload();
  return calendar;
}

export async function unsubscribeCalendar(id: string): Promise<void> {
  await api.deleteCalendar(id);
  reload();
}

/** Shows or hides a calendar's events (at once; saved in the background). */
export const toggleCalendar = (calendar: Calendar) => setCalendarShown(calendar, calendar.hidden);

export function setCalendarShown(calendar: Calendar, shown: boolean): void {
  const hidden = !shown;
  if (calendar.hidden === hidden) return;
  queryClient.setQueryData(calendarsQuery.queryKey, (list) =>
    list?.map((c) => (c.id === calendar.id ? { ...c, hidden } : c)),
  );
  api
    .updateCalendar(calendar.id, { hidden })
    .catch((error: unknown) =>
      toast(`Couldn't save: ${error instanceof Error ? error.message : String(error)}`, {
        tone: 'error',
      }),
    )
    .finally(reload);
}

/** Calendar files by name or type (.ics, the usual export). */
export const isCalendarFile = (file: File) =>
  /\.(ics|ical|icalendar)$/i.test(file.name) || file.type === 'text/calendar';

const MAX_FILE_BYTES = 30 * 1024 * 1024;

/**
 * Imports dropped or chosen .ics files, each as a calendar; a newer export of a calendar already
 * imported updates it (or `calendarId` says which one to replace; `name` and `color` are for a new one). Says how it went in a toast.
 * Returns how many were imported.
 */
export async function importCalendarFiles(
  files: File[],
  options: { calendarId?: string; name?: string; color?: string } = {},
): Promise<number> {
  const calendars = files.filter(isCalendarFile);
  if (calendars.length === 0) {
    toast('Only calendar files (.ics) can be imported', { tone: 'error' });
    return 0;
  }
  let imported = 0;
  for (const file of calendars) {
    if (file.size > MAX_FILE_BYTES) {
      toast(`${file.name} is too large to import`, { tone: 'error' });
      continue;
    }
    try {
      const result = await api.importCalendar({
        ics: await file.text(),
        fileName: file.name,
        ...options,
      });
      const events = result.events === 1 ? '1 event' : `${result.events} events`;
      toast(
        result.created
          ? `Added ${result.calendar.name} from ${file.name} (${events}) — drop a newer export any time to update it`
          : `Updated ${result.calendar.name} from ${file.name} (${events})`,
      );
      imported++;
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), { tone: 'error' });
    }
  }
  reload();
  return imported;
}

/** Fetches every feed now. */
export async function refreshCalendarFeeds(): Promise<void> {
  const list = await api.refreshCalendars();
  queryClient.setQueryData(calendarsQuery.queryKey, list);
  void queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
}
