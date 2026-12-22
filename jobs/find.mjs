#!/usr/bin/env node
/**
 * Finds jobs and applies the free filters. Uses no AI and submits nothing.
 *
 *   npm run scrape                 check the boards known to be live
 *   npm run scrape -- --refresh    recheck every board in jobs/boards.json
 *   npm run scrape -- --discover   also try several thousand guessed names (slow)
 *   npm run scrape -- --no-schools leave out the college and university sites
 */
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';
import { fromRoot, loadSettings } from './lib/config.mjs';
import { companyKey, holdReason, humanStep, pickResume, rank, rejectReason, titleWanted } from './lib/filters.mjs';
import { schoolJobs } from './lib/schools.mjs';
import { ATS, JOB_BOARDS, getJson, pool } from './lib/sources.mjs';
import { loadJobs, saveJobs, writeFileSafe } from './lib/store.mjs';

const LIVE = 'data/live-boards.json';
const args = new Set(process.argv.slice(2));

function boardsToCheck() {
  const all = JSON.parse(readFileSync(fileURLToPath(new URL('./boards.json', import.meta.url)), 'utf8'));
  const live = existsSync(fromRoot(LIVE)) ? JSON.parse(readFileSync(fromRoot(LIVE), 'utf8')) : null;
  const useLive = live && !args.has('--refresh') && !args.has('--discover');
  const list = [];
  for (const ats of Object.keys(ATS)) {
    const names = useLive ? live[ats] : [...all[ats], ...(live?.[ats] || []), ...(args.has('--discover') ? all.unknown : [])];
    for (const slug of new Set(names)) list.push({ ats, slug });
  }
  return { list, useLive, live };
}

/** Merges freshly found jobs into the saved ones. Exported for the tests. */
export function mergeJobs(jobs, found, settings, now = Date.now()) {
  const dropped = {};
  const drop = (job, why) => { (dropped[why] ||= []).push(`${job.company}: ${job.role}`); };
  const kept = [];
  const seen = new Set();
  for (const job of found) {
    if (!/^https?:\/\//.test(job.url || '') || !job.role || seen.has(job.id)) continue;
    seen.add(job.id);
    if (jobs[job.id] && jobs[job.id].status !== 'new') continue; // already dealt with
    const why = rejectReason(job, settings, now);
    if (why) { drop(job, why); delete jobs[job.id]; continue; }
    job.rank = rank(job, settings, now);
    job.resume = pickResume(job.role, settings, job.description);
    job.human = humanStep(job.description);
    kept.push(job);
  }
  // A job first seen on a job board can turn up on the company's own board, where
  // the form can be filled in. Move its score over to the better listing.
  for (const job of kept.filter(j => j.formUrl && !jobs[j.id])) {
    const old = Object.values(jobs).find(o => !o.formUrl && ['new', 'manual'].includes(o.status) && !o.maybeSent
      && companyKey(o.company) === companyKey(job.company) && o.role.trim().toLowerCase() === job.role.trim().toLowerCase());
    if (!old) continue;
    delete jobs[old.id];
    if (old.status === 'new') continue;
    const { fit, fitReason, resume, letterPdf, letterTxt } = old;
    jobs[job.id] = { ...job, fit, fitReason, resume, letterPdf, letterTxt, status: holdReason(job, settings) ? 'manual' : 'strong', reason: holdReason(job, settings) || undefined, openState: 'open', checkedAt: new Date(now).toISOString(), found: old.found };
    kept.splice(kept.indexOf(job), 1);
  }
  // A few strong jobs per company, counting the ones already on file. Skipped
  // and weak ones do not use up a place.
  const count = {};
  for (const j of Object.values(jobs)) {
    if (!['new', 'weak', 'skipped'].includes(j.status)) count[companyKey(j.company)] = (count[companyKey(j.company)] || 0) + 1;
  }
  // The same job can be on a company's board and a job board. Prefer the company's own.
  kept.sort((a, b) => !!b.formUrl - !!a.formUrl || b.rank - a.rank);
  const added = [];
  for (const job of kept) {
    const c = companyKey(job.company);
    if (settings.screening.maxPerCompany && (count[c] || 0) >= settings.screening.maxPerCompany) {
      drop(job, 'another job at the same company ranked higher');
      delete jobs[job.id];
      continue;
    }
    count[c] = (count[c] || 0) + 1;
    if (!jobs[job.id]) added.push(job);
    jobs[job.id] = { ...job, status: 'new', ...(job.board && { openState: 'open', checkedAt: new Date(now).toISOString() }), found: jobs[job.id]?.found || new Date(now).toISOString() };
  }
  return { added, dropped };
}

async function main() {
  const settings = loadSettings();
  const { list, useLive, live } = boardsToCheck();
  console.log(`Checking ${list.length} company boards${useLive ? '' : '. The first full check takes several minutes'}...`);

  const found = [];
  const alive = { greenhouse: [], ashby: [], lever: [] };
  const errors = {};
  const listed = new Set(), readBoards = new Set();
  let done = 0, read = 0;
  await pool(list, 24, async ({ ats, slug }) => {
    const r = await getJson(ATS[ats].url(slug));
    if (r.data) {
      try {
        const jobs = ATS[ats].parse(slug, r.data);
        alive[ats].push(slug);
        read += jobs.length;
        for (const j of jobs) listed.add(j.id);
        readBoards.add(`${ats}/${slug}`);
        // Only wanted titles are kept, because full descriptions for every job use too much memory.
        found.push(...jobs.filter(j => titleWanted(j.role, settings)).map(j => ({ ...j, board: `${ats}/${slug}` })));
      } catch (e) { errors[`${ats}: unexpected format`] = (errors[`${ats}: unexpected format`] || 0) + 1; }
    } else if (r.error) {
      errors[`${ats}: ${r.error}`] = (errors[`${ats}: ${r.error}`] || 0) + 1;
      if (live?.[ats]?.includes(slug)) alive[ats].push(slug); // a passing error, so keep it
    }
    if (++done % 250 === 0) console.log(`  ${done} of ${list.length}, ${read} jobs read so far`);
  });

  for (const [name, board] of Object.entries(JOB_BOARDS)) {
    let n = 0;
    for (const url of board.urls(settings.titles.want)) {
      const r = await getJson(url);
      if (r.data) { const jobs = board.parse(r.data); n += jobs.length; read += jobs.length; found.push(...jobs.filter(j => titleWanted(j.role, settings))); }
      else errors[`${name}: ${r.error || 'not found'}`] = 1;
    }
    console.log(`  ${name}: ${n} jobs`);
  }

  // School problems are reported apart, so they do not make a good board run look like a bad one.
  const schoolErrors = {};
  if (!args.has('--no-schools')) {
    console.log('Checking colleges and universities. This takes a few minutes...');
    const browser = await chromium.launch({ executablePath: process.env.JOBCLAW_CHROMIUM })
      .catch(() => { schoolErrors['Georgia public universities: no browser to read them with'] = 1; });
    try {
      const jobs = await schoolJobs({ browser, terms: settings.titles.want.slice(0, 5), wanted: t => titleWanted(t, settings), errors: schoolErrors, log: console.log });
      read += jobs.length;
      found.push(...jobs);
      console.log(`  ${jobs.length} school jobs with a title you want`);
    } finally { await browser?.close(); }
    if (Object.keys(schoolErrors).length) console.log(`Could not read these schools:\n  ${Object.keys(schoolErrors).join('\n  ')}`);
  }

  const failed = Object.values(errors).reduce((a, b) => a + b, 0);
  if (failed) console.log('Could not read:', Object.entries(errors).map(([k, v]) => `${k} (${v})`).join(', '));
  if (!read) throw new Error('No jobs could be read. Check the internet connection. Nothing was changed.');
  // After a bad run, keep the old list of live boards instead of losing good ones.
  if (failed < list.length / 10) writeFileSafe(LIVE, JSON.stringify(alive));

  const jobs = loadJobs();
  let closed = 0;
  for (const j of Object.values(jobs)) {
    if (['new', 'strong', 'manual'].includes(j.status) && readBoards.has(j.board) && !listed.has(j.id)) {
      Object.assign(j, { status: 'closed', reason: 'no longer listed' });
      closed++;
    }
  }
  const { added, dropped } = mergeJobs(jobs, found, settings);
  saveJobs(jobs);
  writeFileSafe('data/dropped.md', '# Jobs with a wanted title that the filters dropped on the last run\n\n' + Object.entries(dropped)
    .map(([why, l]) => `## ${why} (${l.length})\n\n${l.map(x => `- ${x}`).join('\n')}\n`).join('\n'));

  console.log(`\n${read} jobs read. ${found.length} have a title you want, and ${added.length} new ones pass every filter.`);
  if (closed) console.log(`${closed} saved jobs are no longer listed.`);
  for (const [why, l] of Object.entries(dropped).sort((a, b) => b[1].length - a[1].length)) console.log(`  ${String(l.length).padStart(6)}  ${why}`);
  const waiting = Object.values(jobs).filter(j => j.status === 'new').length;
  console.log(`\n${waiting} jobs are waiting for the fit check. Next: npm run screen`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
