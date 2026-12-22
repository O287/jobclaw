#!/usr/bin/env node
/**
 * Fills in applications for the strong matches.
 *
 *   npm run apply                      practice run. Fills the forms, sends nothing.
 *   npm run apply -- --submit          sends them
 *   npm run apply -- --only <id>,<id>  just these jobs (works with --submit)
 *   npm run apply -- --show            show the browser window
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { basename } from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';
import { fromRoot, loadProfile, loadSettings } from './lib/config.mjs';
import { companyKey, holdReason, rejectReason } from './lib/filters.mjs';
import { blocker, fillForm, isClosed, isConfirmed, submitButton } from './lib/form.mjs';
import { boardState } from './lib/open.mjs';
import { byRank, findJob, loadJobs, saveJobs } from './lib/store.mjs';

const HOSTS = /(^|\.)(greenhouse\.io|ashbyhq\.com|lever\.co)$/;
const onKnownSite = url => { try { const u = new URL(url); return u.protocol === 'https:' && HOSTS.test(u.hostname); } catch { return false; } };

/** Whether the form still holds the resume. Greenhouse shows the file name once its upload worked. */
async function uploaded(page, job) {
  return page.waitForFunction(({ name, mustShow }) => document.body.innerText.includes(name)
    || (!mustShow && [...document.querySelectorAll('input[type="file"]')].some(i => [...i.files].some(f => f.name === name))),
  { name: basename(job.resume), mustShow: job.ats === 'greenhouse' }, { timeout: 20000 }).then(() => true, () => false);
}

/**
 * Handles one job. beforeSend is called right before the Submit button is
 * pressed, so that a crash can never lead to sending the same one twice.
 */
export async function applyTo(page, job, { me, settings, submit, beforeSend = () => {}, allowed = onKnownSite, wait = 20000, stateOf = boardState }) {
  if (!allowed(job.formUrl)) return { status: 'manual', reason: 'the form is on a site this tool does not handle' };
  // Checked here, right before applying, because a job can close at any time.
  const state = await stateOf(job);
  if (state === 'closed') return { status: 'closed', reason: 'no longer listed' };
  if (state !== 'open') return { status: 'manual', reason: 'could not confirm that the job is still open' };
  const res = await page.goto(job.formUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.locator('input[type="file"], input[type="email"]').first().waitFor({ state: 'attached', timeout: 15000 }).catch(() => {});
  if (!allowed(page.url())) return { status: 'manual', reason: 'the form is on a site this tool does not handle' };
  const text = () => page.evaluate(() => document.body.innerText);
  if (!(await page.locator('input[type="file"], input[type="email"]').count())) {
    if ([404, 410].includes(res?.status()) || isClosed(await text())) return { status: 'closed', reason: 'no longer listed' };
    return { status: 'manual', reason: await blocker(page) || 'the application form did not open' };
  }
  if (!submit) {
    // Forms upload files and save answers while being filled in. From here on a
    // practice run may only read, so nothing about the person leaves the computer.
    await page.route('**/*', r => (['GET', 'HEAD'].includes(r.request().method()) ? r.continue() : r.abort()));
  }
  const stop = await blocker(page);
  if (stop) return { status: 'manual', reason: stop };

  const { reasons, letterIn } = await fillForm(page, {
    me, settings, job, resume: fromRoot(job.resume),
    letterPdf: job.letterPdf && fromRoot(job.letterPdf),
    letterText: job.letterTxt ? readFileSync(fromRoot(job.letterTxt), 'utf8') : '',
  });
  // A practice run blocks uploads, so this can only be checked for real.
  if (submit && !(await uploaded(page, job))) reasons.push('the site did not accept the resume file');
  const button = await submitButton(page);
  if (!button) reasons.push('no submit button found');
  const late = await blocker(page);
  if (late) reasons.push(late);
  if (reasons.length) return { status: 'manual', reason: reasons.join('; ') };
  if (!submit) return { status: 'strong', practice: 'ready', letterAttached: letterIn };

  if (isConfirmed(await text())) return { status: 'manual', reason: 'the page is worded in a way that hides whether sending worked' };
  await beforeSend();
  await button.click();
  for (const end = Date.now() + wait; Date.now() < end;) {
    await page.waitForTimeout(500);
    const now = await text().catch(() => '');
    if (isConfirmed(now)) return { status: 'submitted', letterAttached: letterIn };
    const block = await blocker(page).catch(() => null);
    if (block) return { status: 'manual', reason: block };
  }
  return { status: 'manual', maybeSent: true, reason: 'it was sent but the site did not confirm it. Check your email before applying again' };
}

function lock() {
  const file = fromRoot('data/apply.lock');
  mkdirSync(fromRoot('data'), { recursive: true });
  if (existsSync(file)) {
    try { process.kill(Number(readFileSync(file, 'utf8')), 0); } catch { rmSync(file); }
  }
  try { writeFileSync(file, String(process.pid), { flag: 'wx' }); } catch { throw new Error('Another apply run is still going.'); }
  process.on('exit', () => rmSync(file, { force: true }));
}

/** Loads the file fresh each time, since a long run must not undo another command's changes. */
function update(id, change) {
  const jobs = loadJobs();
  Object.assign(jobs[id], change);
  saveJobs(jobs);
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.find((a, i) => a.startsWith('--') ? !['--submit', '--only', '--show'].includes(a) : args[i - 1] !== '--only');
  if (unknown) throw new Error(`Unknown option ${unknown}`);
  const submit = args.includes('--submit');
  const settings = loadSettings(), me = loadProfile();
  lock();

  const jobs = loadJobs();
  for (const j of Object.values(jobs)) {
    if (j.status === 'sending') Object.assign(j, { status: 'manual', maybeSent: true, reason: 'the last run stopped while sending this. Check your email before applying again' });
  }
  const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',').map(i => findJob(jobs, i.trim()).id)) : null;
  const sent = new Set(Object.values(jobs).filter(j => ['submitted', 'applied'].includes(j.status) || j.maybeSent).map(j => `${companyKey(j.company)}/${j.role.toLowerCase()}`));
  const queue = [];
  for (const j of Object.values(jobs).filter(x => x.status === 'strong' && (!only || only.has(x.id))).sort(byRank)) {
    // The settings may have changed since this job was found.
    const why = rejectReason({ ...j, notes: [] }, { ...settings, screening: { ...settings.screening, maxAgeDays: 0 } });
    if (why) Object.assign(j, { status: 'skipped', reason: `your settings now rule it out (${why})` });
    else if (holdReason(j, settings)) Object.assign(j, { status: 'manual', reason: holdReason(j, settings) });
    else if (sent.has(`${companyKey(j.company)}/${j.role.toLowerCase()}`)) Object.assign(j, { status: 'manual', reason: 'you already applied to this title at this company' });
    else if (!j.resume || !existsSync(fromRoot(j.resume))) console.log(`Waiting: ${j.role} at ${j.company} has no resume file (${j.resume || 'none chosen'})`);
    else if (settings.applying.requireLetter && !(j.letterPdf && existsSync(fromRoot(j.letterPdf)))) console.log(`Waiting: ${j.role} at ${j.company} has no cover letter yet`);
    else queue.push(j);
  }
  saveJobs(jobs);
  const todo = queue.slice(0, settings.applying.maxPerRun);
  if (!todo.length) { console.log('No applications are ready.'); return; }
  console.log(submit ? `Sending ${todo.length} of ${queue.length} applications.` : `Practice run for ${todo.length} of ${queue.length} applications. Nothing will be sent.`);

  const browser = await chromium.launch({ headless: !args.includes('--show'), executablePath: process.env.JOBCLAW_CHROMIUM });
  const count = {};
  try {
    for (const job of todo) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block' });
      const page = await context.newPage();
      let sending = false, r;
      try {
        r = await applyTo(page, job, { me, settings, submit, beforeSend: () => { sending = true; update(job.id, { status: 'sending' }); } });
      } catch (e) {
        r = sending
          ? { status: 'manual', maybeSent: true, reason: 'it broke while sending. Check your email before applying again' }
          : { status: 'manual', reason: `the form did not work (${e.message.split('\n')[0].slice(0, 80)})` };
      }
      mkdirSync(fromRoot('output/forms'), { recursive: true });
      const shot = `output/forms/${job.id}.png`;
      await page.screenshot({ path: fromRoot(shot), fullPage: true }).then(() => { r.screenshot = shot; }).catch(() => {});
      await context.close();
      if (r.status === 'submitted') r.sentAt = new Date().toISOString();
      update(job.id, r);
      const label = r.practice || (r.status === 'manual' ? 'on your manual list' : r.status);
      count[label] = (count[label] || 0) + 1;
      console.log(`${label}: ${job.role} at ${job.company}${r.reason ? `. ${r.reason}` : ''}${r.letterAttached === false ? '. This form has no place for a cover letter' : ''}`);
    }
  } finally { await browser.close(); }
  console.log('\n' + Object.entries(count).map(([k, v]) => `${k}: ${v}`).join(', '));
  if (!submit && count.ready) console.log('To send the ready ones: npm run apply -- --submit');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
