#!/usr/bin/env node
/**
 * The fit check. Prints shortened jobs for Claude to score, then saves the scores.
 *
 *   npm run screen                          print the next jobs to score
 *   npm run screen -- --save scores.json    save scores
 *
 * scores.json is a list of { id, fit, reason, resume?, hold? }. fit is 0 to 100.
 * hold is a reason the person must apply by hand.
 */
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { fromRoot, loadSettings } from './lib/config.mjs';
import { holdReason } from './lib/filters.mjs';
import { brief } from './lib/brief.mjs';
import { byRank, findJob, loadJobs, saveJobs, writeFileSafe } from './lib/store.mjs';

/** Exported for the tests. */
export function applyScores(jobs, scores, settings) {
  if (!Array.isArray(scores)) throw new Error('The scores file must hold a list');
  // Check everything first, so a mistake does not leave half the scores saved.
  const checked = scores.map(x => {
    const job = findJob(jobs, x.id);
    if (job.status !== 'new') throw new Error(`${job.id} was already scored (${job.status})`);
    if (typeof x.fit !== 'number' || x.fit < 0 || x.fit > 100) throw new Error(`${job.id}: fit must be a number from 0 to 100`);
    if (!x.reason) throw new Error(`${job.id}: reason is missing`);
    const resume = x.resume || job.resume;
    if (x.resume && !settings.resumes.some(r => r.file === x.resume)) throw new Error(`${job.id}: "${x.resume}" is not one of the resumes in config/search.yml`);
    return [job, x, resume];
  });
  for (const [job, x, resume] of checked) {
    Object.assign(job, { fit: Math.round(x.fit), fitReason: String(x.reason), resume });
    if (job.fit < settings.screening.minimumFit) { job.status = 'weak'; continue; }
    const hold = x.hold || holdReason(job, settings);
    job.status = hold ? 'manual' : 'strong';
    if (hold) job.reason = hold;
  }
  return checked.map(([j]) => j);
}

function main() {
  const settings = loadSettings();
  const jobs = loadJobs();
  const save = process.argv.indexOf('--save');
  if (save > -1) {
    const done = applyScores(jobs, JSON.parse(readFileSync(process.argv[save + 1], 'utf8')), settings);
    for (const j of done.filter(x => x.status !== 'weak')) {
      writeFileSafe(`output/jobs/${j.id}.json`, JSON.stringify({
        id: j.id, company: j.company, role: j.role, url: j.url, location: j.location, pay: j.pay,
        resume: j.resume, fit: j.fit, fitReason: j.fitReason, description: j.description,
      }, null, 2));
    }
    saveJobs(jobs);
    const n = s => done.filter(j => j.status === s).length;
    console.log(`Saved ${done.length} scores. ${n('strong')} strong, ${n('manual')} on the manual list, ${n('weak')} below ${settings.screening.minimumFit}.`);
    return;
  }
  const waiting = Object.values(jobs).filter(j => j.status === 'new').sort(byRank);
  const next = waiting.slice(0, settings.screening.perRun);
  if (!next.length) { console.log('No jobs are waiting for the fit check.'); return; }
  console.log(`${next.length} of ${waiting.length} waiting jobs. Score each one as modes/screen.md describes.`);
  console.log(`Resumes: ${settings.resumes.map(r => r.file + (existsSync(fromRoot(r.file)) ? '' : ' (file not found)')).join(', ') || 'none listed'}`);
  if (settings.never.industries.length) console.log(`Never apply to these industries: ${settings.never.industries.join('; ')}`);
  for (const r of settings.screening.rules) console.log(`Rule: ${r}`);
  for (const j of next) {
    console.log(`\n=== ${j.id}\n${j.role} at ${j.company} | ${j.workKind || 'work type not stated'} | ${j.location || 'no location'} | pay ${j.pay}${j.resume ? ` | ${j.resume}` : ''}`);
    if (j.notes?.length) console.log(`Check: ${j.notes.join('; ')}`);
    console.log(brief(j.description));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}
