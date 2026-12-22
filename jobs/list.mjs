#!/usr/bin/env node
/**
 * Shows where every job stands, and records what the person decided.
 *
 *   npm run jobs                       counts and the manual list
 *   npm run jobs -- --status strong    jobs with one status
 *   npm run jobs -- --applied <id>     you applied to it yourself
 *   npm run jobs -- --skip <id>        you do not want it
 *   npm run jobs -- --retry <id>       let the tool try it again
 */
import { byRank, findJob, loadJobs, manualList, saveJobs } from './lib/store.mjs';

try {
  const [flag, value] = process.argv.slice(2);
  const jobs = loadJobs();
  if (['--applied', '--skip', '--retry'].includes(flag)) {
    const j = findJob(jobs, value);
    if (['submitted', 'applied'].includes(j.status)) throw new Error(`You already applied to ${j.role} at ${j.company}.`);
    if (flag === '--retry') {
      if (j.maybeSent) throw new Error('This one may already have been sent, so it is not tried again. Check your email for a confirmation.');
      if (!j.formUrl || j.fit == null) throw new Error('The tool cannot apply to this one.');
    }
    j.status = { '--applied': 'applied', '--skip': 'skipped', '--retry': 'strong' }[flag];
    if (flag === '--applied') j.sentAt = new Date().toISOString();
    if (flag === '--retry') delete j.reason;
    saveJobs(jobs);
    console.log(`${j.role} at ${j.company} is now "${j.status}".`);
  } else if (flag === '--status') {
    for (const j of Object.values(jobs).filter(x => x.status === value).sort(byRank)) {
      console.log(`${j.fit ?? '--'}  ${j.role} at ${j.company} | pay ${j.pay} | ${j.location}${j.reason ? ` | ${j.reason}` : ''}${j.letterPdf ? ' | letter ready' : ''}\n    ${j.url}\n    ${j.id}`);
    }
  } else if (flag) {
    throw new Error(`Unknown option ${flag}`);
  } else {
    const count = {};
    for (const j of Object.values(jobs)) count[j.status] = (count[j.status] || 0) + 1;
    console.log(Object.entries(count).map(([k, v]) => `${k}: ${v}`).join('  ') || 'No jobs yet. Run: npm run scrape');
    console.log('\n' + manualList(jobs));
  }
} catch (e) { console.error(e.message); process.exit(1); }
