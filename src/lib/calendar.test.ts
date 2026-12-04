import { describe, expect, it } from 'vitest';
import type { CalendarEvent, Entry, Project } from '../../shared/types.ts';
import {
  calendarDays,
  calendarStatus,
  coveredShare,
  coveringEntry,
  eventsByDay,
  guessProject,
} from './calendar.ts';

const at = (day: string, time: string) => new Date(`${day}T${time}:00`).getTime();

const meeting = (
  start: string,
  end: string,
  fields: Partial<CalendarEvent> = {},
  day = '2026-12-02',
): CalendarEvent => ({
  id: `${day}-${start}`,
  calendarId: 'c',
  title: 'Meeting',
  location: '',
  allDay: false,
  start: at(day, start),
  end: at(day, end),
  firstDay: null,
  lastDay: null,
  free: false,
  ...fields,
});

const entry = (start: string, end: string | null, fields: Partial<Entry> = {}): Entry => ({
  id: `e-${start}`,
  description: '',
  note: '',
  projectId: null,
  day: '2026-12-02',
  start: at('2026-12-02', start),
  end: end === null ? null : at('2026-12-02', end),
  duration: 0,
  billable: false,
  locked: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

const NOW = at('2026-12-02', '14:30');

describe('is a meeting tracked?', () => {
  it('measures how much of it entries cover, counting overlaps once', () => {
    const span = { start: at('2026-12-02', '10:00'), end: at('2026-12-02', '11:00') };
    expect(coveredShare(span, [entry('09:30', '10:30'), entry('10:15', '10:45')], NOW)).toBe(0.75);
    expect(coveredShare(span, [entry('10:00', null)], NOW)).toBe(1); // a running timer covers up to now
    expect(coveredShare(span, [entry('11:00', '12:00')], NOW)).toBe(0);
  });

  it('is tracked when most of it is covered, untracked when not, and upcoming before it starts', () => {
    const entries = [entry('10:00', '10:50')];
    expect(calendarStatus(meeting('10:00', '11:00'), entries, NOW)).toBe('tracked');
    expect(calendarStatus(meeting('12:00', '13:00'), entries, NOW)).toBe('untracked');
    expect(calendarStatus(meeting('15:00', '16:00'), entries, NOW)).toBe('upcoming');
  });

  it('never asks to track all-day events, free time or reminders without length', () => {
    expect(calendarStatus(meeting('09:00', '10:00', { free: true }), [], NOW)).toBe('free');
    expect(calendarStatus(meeting('09:00', '09:00'), [], NOW)).toBe('free');
    const offsite = meeting('00:00', '00:00', {
      allDay: true,
      start: null,
      end: null,
      firstDay: '2026-12-07',
      lastDay: '2026-12-08',
    });
    expect(calendarStatus(offsite, [], NOW)).toBe('free');
    expect(calendarDays(offsite)).toEqual(['2026-12-07', '2026-12-08']);
  });
});

describe('days', () => {
  it('puts events on every day they touch', () => {
    const late = { ...meeting('23:00', '23:59'), end: at('2026-12-03', '01:00') };
    expect(calendarDays(late)).toEqual(['2026-12-02', '2026-12-03']);
    expect(calendarDays(meeting('09:00', '10:00'))).toEqual(['2026-12-02']);
    const byDay = eventsByDay([meeting('13:00', '14:00'), meeting('09:00', '10:00'), late]);
    expect(byDay.get('2026-12-02')!.map((e) => e.id)).toEqual([
      '2026-12-02-09:00',
      '2026-12-02-13:00',
      '2026-12-02-23:00',
    ]);
    expect(byDay.get('2026-12-03')).toHaveLength(1);
  });
});

describe('guessing the project', () => {
  const project = (id: string, name: string, archived = false): Project => ({
    id,
    name,
    color: '#5e6ad2',
    rate: null,
    currency: 'NOK',
    archived,
    createdAt: 0,
  });
  const projects = [
    project('a', 'Acme'),
    project('b', 'Acme redesign'),
    project('n', 'Northwind API'),
    project('x', 'Old', true),
  ];

  it('finds a project named in the title, preferring the longest name', () => {
    expect(guessProject('Weekly: Acme redesign review', projects)?.id).toBe('b');
    expect(guessProject('Acme sync', projects)?.id).toBe('a');
    expect(guessProject('northwind api – planning', projects)?.id).toBe('n');
  });

  it('needs a whole word, and skips archived projects', () => {
    expect(guessProject('Acmeville offsite', projects)).toBeNull();
    expect(guessProject('Old friends', projects)).toBeNull();
  });
});

describe('coveringEntry', () => {
  const span = { start: at('2026-12-02', '10:00'), end: at('2026-12-02', '11:00') };
  it('is the entry covering most of the meeting', () => {
    const a = entry('09:30', '10:15');
    const b = entry('10:15', '11:30');
    expect(coveringEntry(span, [a, b], NOW)?.id).toBe(b.id);
  });
  it('picks the earlier on a tie, and none when nothing overlaps', () => {
    const a = entry('10:00', '10:30');
    const b = entry('10:30', '11:00');
    expect(coveringEntry(span, [b, a], NOW)?.id).toBe(a.id);
    expect(coveringEntry(span, [entry('12:00', '13:00')], NOW)).toBeNull();
    expect(coveringEntry(span, [entry('09:00', '10:00')], NOW)).toBeNull();
  });
});
