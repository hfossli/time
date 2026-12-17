/** Deterministic demo data: a few projects and realistic workdays up to (and including) `today`. */

import type { Change, Entry, Note, Project } from '../shared/types.ts';

/** Hourly rates (NOK) for the client projects; internal work has none. */
const RATES: Record<string, number> = {
  'Acme redesign': 1450,
  'Northwind API': 1300,
  Support: 1100,
};

const PROJECTS: [string, string, string[]][] = [
  [
    'Acme redesign',
    '#5e6ad2',
    [
      'Design review',
      'Component library',
      'Landing page polish',
      'Usability test notes',
      'Figma handoff',
    ],
  ],
  [
    'Northwind API',
    '#26b5ce',
    ['Auth endpoints', 'Rate limiting', 'Fix pagination bug', 'Write API docs', 'Code review'],
  ],
  ['Hiring', '#4cb782', ['Interview – frontend candidate', 'Take-home review', 'Debrief']],
  ['Support', '#f2994a', ['Customer escalation', 'Triage inbox', 'Bug reproduction']],
  ['Internal', '#95a2b3', ['Standup', 'Planning', '1:1', 'Retro', 'Email']],
];

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export function sampleData(today: Date, weeks = 6): Required<Omit<Change, 'editLocked'>> {
  const random = rng(42);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const created = today.getTime();
  const projects: Project[] = PROJECTS.map(([name, color], i) => ({
    id: `sample-project-${i + 1}`,
    name,
    color,
    rate: RATES[name] ?? null,
    currency: 'NOK',
    archived: false,
    createdAt: created,
  }));
  const entries: Entry[] = [];
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weeks * 7);
  for (let i = 0; ; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (d > today) break;
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const isToday = d.toDateString() === today.toDateString();
    let minutes = 8 * 60 + 30 + Math.floor(random() * 4) * 15;
    const dayEnd = isToday
      ? Math.min(today.getHours() * 60 + today.getMinutes() - 30, 17 * 60)
      : 16 * 60 + 30 + Math.floor(random() * 4) * 15;
    // Morning standup
    const add = (projectIndex: number, description: string, length: number) => {
      const s = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime();
      entries.push({
        id: `sample-${entries.length + 1}`,
        description,
        note: '',
        projectId: projects[projectIndex].id,
        day: ymd(d),
        start: s,
        end: s + length * 60_000,
        duration: length * 60_000,
        billable: projectIndex <= 1,
        // Anything older than three weeks has been invoiced: locked.
        locked: today.getTime() - d.getTime() > 21 * 86_400_000,
        createdAt: created,
        updatedAt: created,
      });
      minutes += length;
    };
    if (minutes + 15 > dayEnd) continue;
    add(4, 'Standup', 15);
    while (minutes + 30 <= dayEnd) {
      const projectIndex = pick([0, 0, 0, 1, 1, 1, 2, 3, 4]);
      const length = Math.min(pick([30, 45, 60, 60, 90, 90, 120, 150]), dayEnd - minutes);
      add(projectIndex, pick(PROJECTS[projectIndex][2]), length);
      if (minutes >= 11 * 60 + 30 && minutes < 12 * 60 + 30 && random() < 0.8) minutes += 30; // lunch
      if (random() < 0.25) minutes += 15;
    }
  }
  // Private notes: one on an entry, a two-day note and a single-day note this week.
  const key = (offset: number) =>
    ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  // An entry logged as hours only — no time of day.
  entries.push({
    id: 'sample-untimed-1',
    description: 'Workshop prep (evening)',
    note: '',
    projectId: projects[0].id,
    day: key(-2),
    start: null,
    end: null,
    duration: 90 * 60_000,
    billable: true,
    locked: false,
    createdAt: created,
    updatedAt: created,
  });
  const review = entries.findLast((e) => e.description === 'Design review');
  if (review) review.note = 'Agreed to drop the carousel. Follow up with Kari about copy.';
  const notes: Note[] = [
    {
      id: 'sample-note-1',
      text: 'Team offsite in Oslo',
      days: [key(-8), key(-7)],
      time: null,
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'sample-note-2',
      text: 'Dentist 15:00 — left early',
      days: [key(-1)],
      time: null,
      createdAt: created,
      updatedAt: created,
    },
  ];
  return {
    upsertProjects: projects,
    deleteEntries: [],
    upsertEntries: entries,
    deleteProjects: [],
    deleteNotes: [],
    upsertNotes: notes,
  };
}
