/**
 * `pnpm seed [email] [password]` — demo data in an account of the data folder (TIME_DATA or ./data):
 * the account is created when it doesn't exist (default demo@example.com / time-demo). Refuses an
 * account that has hours, unless `--force`.
 */

import { openLocal } from './local.ts';
import { hashPassword } from './password.ts';
import { applyChange, parseChange, snapshot } from './repo.ts';
import { sampleData } from './sample.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const force = process.argv.includes('--force');
const [email = 'demo@example.com', password = 'time-demo'] = args;

const store = openLocal();
if (store.accounts.existingData()) {
  // The first account gets data/time.sqlite — the real hours from before accounts, not demo data.
  console.error(
    'This data folder has hours from before accounts (time.sqlite), which go to the first account. ' +
      'Create your own account in the app first, or seed another folder: TIME_DATA=/tmp/demo pnpm seed',
  );
  store.close();
  process.exit(1);
}
const existing = store.accounts.login(email);
const user =
  existing ?? store.accounts.createUser({ email, password: await hashPassword(password) });
const db = store.dbOf(user.id);
const before = snapshot(db);
if (!force && (before.entries.length > 0 || before.projects.length > 0)) {
  console.error(`${email} already has hours. Run with --force to add the sample data anyway.`);
  store.close();
  process.exit(1);
}
const change = parseChange(sampleData(new Date()));
applyChange(db, change);
console.log(
  `Seeded ${change.upsertProjects.length} projects and ${change.upsertEntries.length} entries for ${email}` +
    (existing ? '' : ` (password: ${password})`),
);
store.close();
