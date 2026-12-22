#!/usr/bin/env node
/**
 * Checks that the strong matches and the manual list are still open, and removes
 * the ones that are not. Jobs not scored yet were seen open by the last search.
 *
 *   npm run check
 */
import { chromium } from 'playwright';
import { boardState, visitPosting } from './lib/open.mjs';
import { pool } from './lib/sources.mjs';
import { loadJobs, saveJobs } from './lib/store.mjs';

try {
  const todo = Object.values(loadJobs()).filter(j => ['strong', 'manual'].includes(j.status) && !j.maybeSent);
  const count = { open: 0, closed: 0, unclear: 0 };
  let browser;
  try {
    await pool(todo, 5, async job => {
      let state = await boardState(job);
      if (state === 'unclear') {
        browser ||= chromium.launch({ executablePath: process.env.JOBCLAW_CHROMIUM });
        const page = await (await browser).newPage();
        state = await visitPosting(page, job);
        await page.close();
      }
      count[state]++;
      const jobs = loadJobs();
      Object.assign(jobs[job.id], { openState: state, checkedAt: new Date().toISOString() });
      if (state === 'closed') Object.assign(jobs[job.id], { status: 'closed', reason: 'no longer listed' });
      saveJobs(jobs);
      if (state !== 'open') console.log(`${state}: ${job.role} at ${job.company}`);
    });
  } finally { await (await browser)?.close(); }
  console.log(`${count.open} still open, ${count.closed} closed and removed, ${count.unclear} could not be confirmed.`);
} catch (e) { console.error(e.message); process.exit(1); }
