/**
 * Subscribed calendars (server/calendars.ts): the list, the events of what's on screen, and
 * subscribing, editing and removing. They're settings and read-only feeds, not tracked data, so they
 * don't go through `Change` (no undo, no change log, and the secret address stays off the log).
 */

import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Calendar, CalendarEvent } from '../../shared/types.ts';
import { t } from '../lib/i18n.ts';
import { errorText } from '../lib/serverError.ts';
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
      toast(t("Couldn't save: {error}", { error: errorText(error) }), { tone: 'error' }),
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
    toast(t('Only calendar files (.ics) can be imported'), { tone: 'error' });
    return 0;
  }
  let imported = 0;
  for (const file of calendars) {
    if (file.size > MAX_FILE_BYTES) {
      toast(t('{file} is too large to import', { file: file.name }), { tone: 'error' });
      continue;
    }
    try {
      const result = await api.importCalendar({
        ics: await file.text(),
        fileName: file.name,
        ...options,
      });
      const vars = { name: result.calendar.name, file: file.name, count: result.events };
      toast(
        result.created
          ? result.events === 1
            ? t(
                'Added {name} from {file} ({count} event) — drop a newer export any time to update it',
                vars,
              )
            : t(
                'Added {name} from {file} ({count} events) — drop a newer export any time to update it',
                vars,
              )
          : result.events === 1
            ? t('Updated {name} from {file} ({count} event)', vars)
            : t('Updated {name} from {file} ({count} events)', vars),
      );
      imported++;
    } catch (error) {
      toast(errorText(error), { tone: 'error' });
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
