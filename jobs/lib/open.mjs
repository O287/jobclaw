import { isClosed } from './form.mjs';
import { ATS, getJson } from './sources.mjs';

/** Splits a saved job's board ("lever/acme") and its id on that board. */
function onBoard(job) {
  const [ats, slug] = String(job.board || '').split('/');
  if (!ATS[ats] || !slug) return null;
  return { ats, slug, key: job.id.slice(`${{ greenhouse: 'gh', ashby: 'as', lever: 'lv' }[ats]}-${slug}-`.length) };
}

/**
 * Asks the company's own board whether a job is still listed.
 * Returns open, closed or unclear.
 */
export async function boardState(job, get = getJson) {
  if (job.apiUrl) {
    const r = await get(job.apiUrl);
    if (r.missing) return 'closed';
    return r.data?.jobPostingInfo?.canApply || r.data?.active === true ? 'open' : r.data?.active === false ? 'closed' : 'unclear';
  }
  const b = onBoard(job);
  if (!b) return 'unclear';
  // Ashby has no address for one job, so its whole board is read.
  const url = {
    greenhouse: `https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs/${b.key}`,
    ashby: ATS.ashby.url(b.slug),
    lever: `https://api.lever.co/v0/postings/${b.slug}/${b.key}`,
  }[b.ats];
  const r = await get(url);
  if (r.missing) return 'closed';
  if (!r.data) return 'unclear';
  if (b.ats === 'ashby') return ATS.ashby.parse(b.slug, r.data).some(j => j.id === job.id) ? 'open' : 'closed';
  return String(r.data.id) === b.key ? 'open' : 'unclear';
}

/** Judges a posting's web page. "open" needs the job title and an Apply button, not just a page that loads. */
export function pageState({ status, text, role, applyButton, sameJob, url = '' }) {
  if (status === 404 || status === 410 || isClosed(text) || /not[_-]?found|expired/i.test(url)) return 'closed';
  if (status >= 400 || !sameJob) return 'unclear';
  const flat = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return flat(text).includes(flat(role)) && applyButton ? 'open' : 'unclear';
}

export async function visitPosting(page, job) {
  try {
    const res = await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    const applyButton = await page.locator('a:visible, button:visible').evaluateAll(all => all.some(b => /^(easy )?apply\b|^i'm interested/i.test((b.innerText || '').trim())));
    // Taken-down jobs often redirect to the site's front page or search page.
    const last = u => new URL(u).pathname.split('/').filter(Boolean).pop() || '';
    const sameJob = last(page.url()) === last(job.url);
    return pageState({ status: res?.status() ?? 0, text: await page.evaluate(() => document.body.innerText), role: job.role, applyButton, sameJob, url: page.url() });
  } catch { return 'unclear'; }
}
