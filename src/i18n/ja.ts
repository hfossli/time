import { calendar } from './ja/calendar.ts';
import { core } from './ja/core.ts';
import { reports } from './ja/reports.ts';
import { shell } from './ja/shell.ts';
import { track } from './ja/track.ts';

/** The Japanese dictionary: English UI text → Japanese, one file per part of the app. */
export const ja = { ...core, ...track, ...shell, ...reports, ...calendar };
