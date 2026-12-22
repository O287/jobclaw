import { createHash } from 'crypto';
import { yearly, periodOf } from './salary.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', hellip: '…', pound: '£', euro: '€' };
const decode = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

export function htmlToText(html) {
  let s = String(html || '');
  if (/&lt;\/?\w/.test(s)) s = decode(s); // Greenhouse sends its HTML escaped
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/div|\/h\d|\/ul|\/ol|p|h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return decode(s).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();
}

const iso = d => { const t = typeof d === 'number' && d < 1e12 ? d * 1000 : d; const x = new Date(t); return d && !isNaN(x) ? x.toISOString() : null; };
const KIND = { remote: 'remote', hybrid: 'hybrid', onsite: 'onsite', 'on-site': 'onsite' };

// Turn each site's own format into one shape.

export const parseGreenhouse = (slug, d) => (d.jobs || []).map(j => ({
  id: `gh-${slug}-${j.id}`, ats: 'greenhouse', company: j.company_name || slug, role: j.title,
  location: j.location?.name || '', url: j.absolute_url,
  // The hosted form works even for companies that show jobs on their own site.
  formUrl: `https://boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(slug)}&token=${j.id}`,
  description: htmlToText(j.content), posted: iso(j.first_published || j.updated_at),
}));

export const parseAshby = (slug, d) => (d.jobs || []).filter(j => j.isListed !== false).map(j => {
  const pay = (j.compensation?.summaryComponents || []).find(c => c.compensationType === 'Salary');
  return {
    id: `as-${slug}-${j.id}`, ats: 'ashby', company: d.jobBoard?.organizationName || slug, role: j.title,
    location: [j.location, ...(j.secondaryLocations || []).map(l => l.location)].filter(Boolean).join('; '),
    workKind: KIND[String(j.workplaceType || '').toLowerCase()] || (j.isRemote ? 'remote' : null),
    url: j.jobUrl || `https://jobs.ashbyhq.com/${slug}/${j.id}`,
    formUrl: j.applyUrl || `https://jobs.ashbyhq.com/${slug}/${j.id}/application`,
    employmentType: String(j.employmentType || '').replace(/([a-z])([A-Z])/g, '$1-$2'),
    salary: pay ? yearly(pay.minValue, pay.maxValue, periodOf(pay.interval), pay.currencyCode) : null,
    description: j.descriptionPlain || htmlToText(j.descriptionHtml), posted: iso(j.publishedAt),
  };
});

export const parseLever = (slug, d) => (Array.isArray(d) ? d : []).map(j => ({
  id: `lv-${slug}-${j.id}`, ats: 'lever', company: slug, role: j.text,
  location: (j.categories?.allLocations?.length ? j.categories.allLocations : [j.categories?.location]).filter(Boolean).join('; '),
  workKind: KIND[String(j.workplaceType || '').toLowerCase()] || null,
  url: j.hostedUrl, formUrl: j.applyUrl || `${j.hostedUrl}/apply`, employmentType: j.categories?.commitment || '',
  salary: j.salaryRange ? yearly(j.salaryRange.min, j.salaryRange.max, periodOf(j.salaryRange.interval), j.salaryRange.currency) : null,
  description: [j.descriptionPlain, ...(j.lists || []).map(l => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain].filter(Boolean).join('\n'),
  posted: iso(j.createdAt),
}));

export const ATS = {
  greenhouse: { url: s => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`, parse: parseGreenhouse },
  ashby: { url: s => `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true`, parse: parseAshby },
  lever: { url: s => `https://api.lever.co/v0/postings/${s}?mode=json`, parse: parseLever },
};

const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
// Web addresses are too long for a file name, and cutting them short makes different jobs look the same.
const jobKey = k => (/^https?:/.test(k) ? `${slugify(new URL(k).pathname.split('/').filter(Boolean).pop()).slice(0, 40)}-${createHash('sha256').update(k).digest('hex').slice(0, 8)}` : slugify(k));
const listing = (site, j) => ({ ...j, company: htmlToText(j.company), ats: site, formUrl: null, id: `${site}-${jobKey(String(j.key || j.url))}` });

// Job boards only link out to a company's own form, so these always end on the manual list.
export const JOB_BOARDS = {
  jobicy: {
    urls: titles => titles.map(t => `https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(t)}`),
    parse: d => (d.jobs || []).map(j => listing('jobicy', {
      key: j.id, company: j.companyName, role: htmlToText(j.jobTitle), location: j.jobGeo === 'Anywhere' ? 'Anywhere' : j.jobGeo || '', workKind: 'remote',
      url: j.url, employmentType: [j.jobType].flat().join(' '), description: htmlToText(j.jobDescription), posted: iso(j.pubDate),
      salary: yearly(j.salaryMin ?? j.annualSalaryMin, j.salaryMax ?? j.annualSalaryMax, periodOf(j.salaryPeriod) || 'year', j.salaryCurrency),
    })),
  },
  remoteok: {
    urls: () => ['https://remoteok.com/api'],
    parse: d => (Array.isArray(d) ? d : []).filter(j => j.position).map(j => listing('remoteok', {
      key: j.id, company: j.company, role: j.position, location: j.location || '', workKind: 'remote',
      url: /^https?:/.test(j.url) ? j.url : `https://remoteok.com${j.url}`, description: htmlToText(j.description), posted: iso(j.date),
      salary: yearly(j.salary_min, j.salary_max, 'year', 'USD'),
    })),
  },
  himalayas: {
    urls: titles => titles.map(t => `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(t)}`),
    parse: d => (d.jobs || []).map(j => listing('himalayas', {
      key: j.guid, company: j.companyName, role: j.title, workKind: 'remote', url: j.applicationLink || j.guid,
      location: (j.locationRestrictions || []).map(l => l?.name || l).join('; '), employmentType: j.employmentType || '',
      description: htmlToText(j.description), posted: iso(j.pubDate), salary: yearly(j.minSalary, j.maxSalary, 'year', j.currency),
    })),
  },
};

export async function getJson(url, { ms = 20000, body } = {}) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'jobclaw/2', Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    if (r.status === 404) return { missing: true };
    if (!r.ok) return { error: `HTTP ${r.status}` };
    return { data: await r.json() };
  } catch (e) {
    return { error: e.cause?.code || e.name };
  }
}

/** Runs fn over items, a fixed number at a time. */
export async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}
