/** `pnpm seed` — fills the database (TIME_DB or data/time.sqlite) with demo data. Refuses if it has data. */

import { defaultDbPath, openDatabase } from './db.ts';
import { applyChange, parseChange, snapshot } from './repo.ts';
import { sampleData } from './sample.ts';

const db = openDatabase();
const force = process.argv.includes('--force');
const existing = snapshot(db);
if (!force && (existing.entries.length > 0 || existing.projects.length > 0)) {
  console.error(
    `${defaultDbPath()} already has data. Run with --force to add the sample data anyway.`,
  );
  process.exit(1);
}
const change = parseChange(sampleData(new Date()));
applyChange(db, change);
console.log(
  `Seeded ${change.upsertProjects.length} projects and ${change.upsertEntries.length} entries into ${defaultDbPath()}`,
);
db.close();
