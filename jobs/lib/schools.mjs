/* College and university job sites. Their forms need an account, so every match ends on the manual list. */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { getJson, htmlToText, pool } from './sources.mjs';

export const SCHOOLS = JSON.parse(readFileSync(fileURLToPath(new URL('../schools.json', import.meta.url)), 'utf8'));
const GEORGIA = 'https://careers.hprod.onehcm.usg.edu/psc/careers/CAREERS/HRMS/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL';
const iso = d => { const x = new Date(d); return d && !isNaN(x) ? x.toISOString() : null; };
const KIND = [[/not (available|eligible|offered)|on-?site|on campus|in[- ]person/i, 'onsite'], [/hybrid|flex/i, 'hybrid'], [/remote|telework/i, 'remote']];

/** Turns a site's own "work type" field into remote, hybrid or onsite. */
export const kindFrom = text => KIND.find(([re]) => re.test(text || ''))?.[1] || null;

/** Universities word this differently from companies, and most jobs are on campus unless they say otherwise. */
export function schoolWorkKind(text) {
  const t = String(text || '');
  if (/(remote|telework|hybrid)[^.\n]{0,60}\b(not|isn't|ineligible)\b[^.\n]{0,30}(offered|available|eligible|permitted|an option)|\bnot\b[^.\n]{0,30}\b(eligible|available)\b[^.\n]{0,20}\b(remote|telework|hybrid)|(onsite|on-site|in-person) attendance is required|\bfully (on-?site|in[- ]person)\b|100% (on-?site|in[- ]person)/i.test(t)) return 'onsite';
  if (/\bhybrid\b[^.\n]{0,40}\b(role|position|work|schedule|arrangement|eligible|remote)|\b(work|schedule|modality|arrangement|location)\b[^.\n]{0,25}\bhybrid\b/i.test(t)) return 'hybrid';
  if (/\b(fully|100%|completely|entirely) remote\b|\bremote (position|role|job)\b|\b(position|role|job) (is|may be|can be) (performed |worked )?(fully )?remote|\bwork (type|location|modality|arrangement)\s*:?\s*remote\b/i.test(t)) return 'remote';
  return null;
}

export const workdayApi = (s, path) => `https://${s.host}/wday/cxs/${s.host.split('.')[0]}/${s.site}${path}`;

export function parseWorkday(s, d) {
  const j = d?.jobPostingInfo;
  if (!j) return null;
  const description = htmlToText(j.jobDescription);
  return {
    id: `wd-${s.host.split('.')[0]}-${j.jobReqId}`, ats: 'workday', school: true, company: s.name, role: j.title, formUrl: null,
    url: j.externalUrl, location: [j.location, ...(j.additionalLocations || [])].filter(Boolean).join('; '),
    workKind: kindFrom(j.remoteType) || (/\bremote\b/i.test(j.location) ? 'remote' : null) || schoolWorkKind(description),
    employmentType: j.timeType || '', description, posted: iso(j.startDate),
  };
}

const pause = ms => new Promise(r => setTimeout(r, ms));

/** Workday turns some automated readers away. Requests go one at a time, and a refusal is reported, not worked around. */
async function workdayGet(url, options) {
  await pause(1500);
  const r = await getJson(url, options);
  return r.error === 'HTTP 429' ? { error: 'the site refused automated reading, so search it by hand' } : r;
}

export async function workdayJobs(s, terms, wanted, errors) {
  const hits = new Set();
  for (const searchText of terms) {
    const r = await workdayGet(workdayApi(s, '/jobs'), { body: { appliedFacets: {}, limit: 20, offset: 0, searchText } });
    if (!r.data) { errors[`${s.name}: ${r.error || 'not found'}`] = 1; break; }
    for (const j of r.data.jobPostings || []) if (j.title && wanted(j.title)) hits.add(j.externalPath);
  }
  const out = [];
  for (const path of hits) {
    const r = await workdayGet(workdayApi(s, path));
    const job = r.data && parseWorkday(s, r.data);
    if (job) out.push({ ...job, apiUrl: workdayApi(s, path) });
    else errors[`${s.name}: ${r.error || 'a posting could not be read'}`] = 1;
  }
  return out;
}

export function parseSmartRecruiters(s, j) {
  const description = Object.values(j.jobAd?.sections || {}).map(x => htmlToText(`${x.title || ''}\n${x.text || ''}`)).join('\n');
  return {
    id: `sr-${s.id.toLowerCase()}-${j.id}`, ats: 'smartrecruiters', school: true, company: s.name, role: j.name.trim(), formUrl: null,
    url: j.postingUrl, apiUrl: `https://api.smartrecruiters.com/v1/companies/${s.id}/postings/${j.id}`,
    location: j.location?.fullLocation || '', workKind: j.location?.remote ? 'remote' : j.location?.hybrid ? 'hybrid' : schoolWorkKind(description),
    employmentType: j.typeOfEmployment?.label || '', description, posted: iso(j.releasedDate),
  };
}

export async function smartRecruitersJobs(s, wanted, errors) {
  const base = `https://api.smartrecruiters.com/v1/companies/${s.id}/postings`;
  const out = [];
  for (let offset = 0, total = 1; offset < total; offset += 100) {
    const r = await getJson(`${base}?limit=100&offset=${offset}`);
    if (!r.data) { errors[`${s.name}: ${r.error || 'not found'}`] = 1; break; }
    total = r.data.totalFound;
    for (const j of r.data.content.filter(x => wanted(x.name))) {
      const one = await getJson(`${base}/${j.id}`);
      if (one.data?.active) out.push(parseSmartRecruiters(s, one.data));
    }
  }
  return out;
}

const tag = (x, name) => htmlToText((new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(x) || [])[1] || '');

export const parsePeopleAdminFeed = xml => String(xml).split('<entry>').slice(1)
  .map(e => ({ url: tag(e, 'id'), role: tag(e, 'title'), posted: iso(tag(e, 'published')) })).filter(e => /^https:\/\//.test(e.url));

export function parsePeopleAdmin(s, entry, html) {
  const description = htmlToText(String(html).replace(/^[\s\S]*?Posting Details/, ''));
  const field = name => (new RegExp(`(?:^|\\n) ?${name}s? ?\\n ?([^\\n]+)`, 'i').exec(description) || [])[1] || '';
  return {
    id: `pa-${s.host.split('.').find(p => p !== 'www')}-${entry.url.split('/').pop()}`, ats: 'peopleadmin', school: true, company: s.name, role: entry.role, formUrl: null,
    url: entry.url, location: field('(?:Location of Vacancy|Job Location|Work Location|Location|City)') || s.name, workKind: schoolWorkKind(description),
    employmentType: field('Full\\/Part time') || field('Full Time or Part Time\\?'), description, posted: entry.posted,
  };
}

async function getText(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'jobclaw/2' } });
    return r.ok ? { text: await r.text() } : { error: `HTTP ${r.status}` };
  } catch (e) { return { error: e.cause?.code || e.name }; }
}

export async function peopleAdminJobs(s, wanted, errors) {
  const feed = await getText(`https://${s.host}/postings/search.atom`);
  if (!feed.text) { errors[`${s.name}: ${feed.error}`] = 1; return []; }
  const out = [];
  await pool(parsePeopleAdminFeed(feed.text).filter(e => wanted(e.role)), 3, async e => {
    const page = await getText(e.url);
    if (page.text) out.push(parsePeopleAdmin(s, e, page.text));
    else errors[`${s.name}: ${page.error}`] = 1;
  });
  return out;
}

export function parseGeorgiaRow(text) {
  const f = name => (new RegExp(`^${name}[ \\t]*(.*)$`, 'm').exec(text) || [])[1]?.trim() || '';
  const unit = f('Business Unit');
  const site = Object.entries(SCHOOLS.georgia).find(([k]) => k !== 'comment' && unit.includes(k))?.[1] || null;
  return { role: text.trim().split('\n')[0].trim(), key: f('Job ID'), location: f('Location'), unit, site, posted: iso(f('Posted Date')) };
}

export const georgiaUrl = (site, key) => `${GEORGIA}?Page=HRS_APP_JBPST_FL&Action=U&FOCUS=Applicant&SiteId=${site}&JobOpeningId=${key}&PostingSeq=1`;

/** Opens one page and waits until its text shows up, because the site keeps loading long after. */
async function open(page, url, ready) {
  await page.goto(url, { timeout: 45000, waitUntil: 'commit' });
  await page.waitForFunction(re => new RegExp(re, 'i').test(document.body?.innerText || ''), ready, { timeout: 40000 });
}

/** Georgia's shared site has no feed, so a browser reads it, one page at a time. */
export async function georgiaJobs(browser, wanted, errors, log = () => {}) {
  const rows = new Map();
  const page = await (await browser.newContext()).newPage();
  const box = page.locator('[id="HRS_SCH_WRK_HRS_SCH_TEXT100"]');
  const list = page.locator('[id^="HRS_AGNT_RSLT_I$0_row_"]');
  for (const term of SCHOOLS.georgiaSearchWords) {
    try {
      await open(page, `${GEORGIA}?Page=HRS_APP_SCHJOB_FL&Action=U`, '\\d+ jobs? found');
      await box.fill(term);
      await page.locator('[id="HRS_SCH_WRK_FLU_HRS_SEARCH_BTN"]').click();
      // The site keeps showing the last search until the new one is ready.
      await page.waitForFunction(q => document.body.innerText.includes(`found for: "${q}"`) || /no (jobs|results) (were )?found|0 jobs found/i.test(document.body.innerText), term, { timeout: 30000 });
      await page.waitForTimeout(500);
      // More rows load as the list is scrolled, 50 at a time.
      for (let n = 0, i = 0; i < 20; i++) {
        n = await list.count();
        if (!n || n % 50) break;
        await list.last().scrollIntoViewIfNeeded();
        await page.mouse.wheel(0, 4000);
        const more = await page.waitForFunction(k => document.querySelectorAll('[id^="HRS_AGNT_RSLT_I$0_row_"]').length > k, n, { timeout: 8000 }).catch(() => null);
        if (!more) break;
      }
      const got = (await list.allInnerTexts()).map(parseGeorgiaRow);
      for (const r of got) if (r.key && wanted(r.role)) rows.set(r.key, r);
      log(`  Georgia public universities, "${term}": ${got.length} jobs`);
    } catch (e) { errors[`Georgia public universities, "${term}": ${e.name}`] = 1; }
  }
  const out = [];
  for (const r of rows.values()) {
    if (!r.site) { errors[`Georgia public universities: no site id for "${r.unit}"`] = 1; continue; }
    try {
      const url = georgiaUrl(r.site, r.key);
      await open(page, url, 'Job ID\\s*\\d+');
      const text = await page.evaluate(() => document.body.innerText);
      const description = text.replace(/^[\s\S]*?Next Job/, '').trim();
      out.push({
        id: `usg-${r.key}`, ats: 'oneusg', school: true, company: r.unit === 'Board of Regents' ? 'University System of Georgia' : r.unit, role: r.role, formUrl: null, url,
        location: r.location, workKind: schoolWorkKind(description), description, posted: r.posted,
        employmentType: `${/Part-Time/.test(text.slice(0, 1200)) ? 'part-time' : 'full-time'}${/Temporary$/m.test(text.slice(0, 1200)) ? ' temporary' : ''}`,
      });
    } catch (e) { errors[`Georgia public universities: ${e.name} on job ${r.key}`] = 1; }
  }
  await page.context().close();
  return out;
}

/** Reads every school. A school that fails is reported and does not stop the others. */
export async function schoolJobs({ browser, terms, wanted, errors, log }) {
  const workday = async () => {
    const all = [];
    for (const s of SCHOOLS.workday) all.push(...await workdayJobs(s, terms, wanted, errors));
    return all;
  };
  return (await Promise.all([
    workday(),
    ...SCHOOLS.peopleadmin.map(s => peopleAdminJobs(s, wanted, errors)),
    ...SCHOOLS.smartrecruiters.map(s => smartRecruitersJobs(s, wanted, errors)),
    browser ? georgiaJobs(browser, wanted, errors, log) : [],
  ])).flat();
}
