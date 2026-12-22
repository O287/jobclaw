import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { fromRoot } from './config.mjs';

/*
 * data/jobs.json holds one record per job that passed the free filters.
 *
 *   new          passed the filters, waiting for the fit check
 *   weak         fit check scored it too low
 *   strong       good fit, waiting for a cover letter and an application
 *   manual       needs the person. On the manual list.
 *   sending      the Submit button was about to be pressed
 *   submitted    the site confirmed the application
 *   applied      the person applied by hand
 *   skipped      the person said no
 *   closed       the company took the posting down
 *
 * A job left in "sending" may or may not have gone through, so it is never
 * sent again. It moves to the manual list on the next run.
 */
const FILE = 'data/jobs.json';

export function writeFileSafe(path, text) {
  const file = fromRoot(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

export function loadJobs() {
  const file = fromRoot(FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

export function saveJobs(jobs) {
  writeFileSafe(FILE, JSON.stringify(jobs, null, 1));
  writeFileSafe('data/manual-list.md', manualList(jobs));
}

export const byRank = (a, b) => (b.fit ?? -1) - (a.fit ?? -1) || (b.rank ?? 0) - (a.rank ?? 0);

/** Finds a job by its full id or by an unambiguous start of it. */
export function findJob(jobs, id) {
  if (jobs[id]) return jobs[id];
  const hits = Object.values(jobs).filter(j => id && j.id.startsWith(id));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `"${id}" matches several jobs` : `No job with id "${id}"`);
}

const cell = v => String(v ?? '').replace(/[|\r\n]+/g, ' ').replace(/[[\]<>]/g, '').trim();

export function manualList(jobs) {
  const all = Object.values(jobs).filter(j => j.status === 'manual').sort(byRank);
  const rows = [...all.filter(j => !j.pension), ...all.filter(j => j.pension)];
  const lines = ['# Jobs to apply to yourself', '',
    rows.length ? `${rows.length} waiting, best fit first.` : 'Nothing is waiting for you.', ''];
  if (rows.length) {
    lines.push('| Fit | Company | Role | Still open | Pay | Location | Why it needs you | Resume | Id |', '|---|---|---|---|---|---|---|---|---|');
    for (const j of rows) {
      if (j.pension && !rows[rows.indexOf(j) - 1]?.pension) lines.push('', '## Pay under your minimum, but may offer a pension', '', ...lines.slice(4, 6));
      lines.push(`| ${j.fit ?? ''} | ${cell(j.company)} | [${cell(j.role)}](${encodeURI(decodeURISafe(j.url)).replace(/\)/g, '%29')}) | ${j.checkedAt ? `${j.openState}, ${j.checkedAt.slice(0, 10)}` : 'not checked'} | ${cell(j.pay)} | ${cell(j.location)} | ${cell(j.reason)} | ${cell(j.resume)} | ${j.id} |`);
    }
    lines.push('', 'After you apply, run `npm run jobs -- --applied <id>`. To drop one, run `npm run jobs -- --skip <id>`.');
  }
  return lines.join('\n') + '\n';
}

function decodeURISafe(u) { try { return decodeURI(u); } catch { return u; } }
