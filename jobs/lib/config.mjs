import { existsSync, readFileSync } from 'fs';
import { dirname, isAbsolute, resolve } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'yaml';

export const CODE = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Where settings, resumes and records live. Set JOBCLAW_HOME to keep them outside the repository. */
export const ROOT = process.env.JOBCLAW_HOME || CODE;

export const fromRoot = p => (isAbsolute(p) ? p : resolve(ROOT, p));

const list = v => (v == null ? [] : Array.isArray(v) ? v : [v]).map(x => (typeof x === 'string' ? x.trim() : x)).filter(Boolean);
const number = (v, name, fallback) => {
  if (v == null || v === '') return fallback;
  const n = Number(String(v).replace(/[$,\s]/g, '').replace(/k$/i, '000'));
  if (!Number.isFinite(n) || n < 0) throw new Error(`config/search.yml: ${name} must be a number, not "${v}"`);
  return n;
};
const flag = (v, name, fallback) => {
  if (v == null) return fallback;
  if (typeof v !== 'boolean') throw new Error(`config/search.yml: ${name} must be true or false`);
  return v;
};

const WORK = ['remote', 'hybrid', 'onsite'];
const TYPES = ['full-time', 'part-time', 'contract', 'temporary', 'internship'];

/** Checks the settings and fills in defaults, so a typo cannot silently widen the search. */
export function normalizeSettings(raw) {
  const s = raw || {};
  const accept = list(s.location?.accept).map(x => x.toLowerCase());
  if (!accept.length || accept.some(a => !WORK.includes(a))) {
    throw new Error(`config/search.yml: location.accept must list one or more of ${WORK.join(', ')}`);
  }
  const types = list(s.never_apply?.employment_types).map(x => x.toLowerCase());
  const badType = types.find(t => !TYPES.includes(t));
  if (badType) throw new Error(`config/search.yml: unknown employment type "${badType}". Use ${TYPES.join(', ')}`);

  const want = list(s.titles?.want);
  if (!want.length || want.some(t => /replace me/i.test(t))) {
    throw new Error('config/search.yml: put the job titles you want under titles.want');
  }
  const cities = list(s.location?.cities);
  if (!cities.length && accept.some(a => a !== 'remote')) {
    throw new Error('config/search.yml: hybrid and onsite jobs need at least one entry under location.cities');
  }
  return {
    titles: { want, avoid: list(s.titles?.avoid) },
    location: {
      accept, cities,
      countries: list(s.location?.countries),
      checkPlaces: list(s.location?.check_places),
      maxOfficeDays: number(s.location?.max_office_days, 'location.max_office_days', 5),
      keepUnclear: flag(s.location?.keep_unclear, 'location.keep_unclear', false),
    },
    salary: {
      currency: String(s.salary?.currency || 'USD').toUpperCase(),
      minimum: number(s.salary?.minimum, 'salary.minimum', 0),
      maximum: number(s.salary?.maximum, 'salary.maximum', 0),
      goal: number(s.salary?.goal, 'salary.goal', 0),
      keepUnlisted: flag(s.salary?.keep_unlisted, 'salary.keep_unlisted', true),
    },
    never: {
      companies: list(s.never_apply?.companies),
      words: list(s.never_apply?.words),
      industries: list(s.never_apply?.industries),
      types,
    },
    applyMyself: list(s.apply_myself?.companies),
    pensionEmployers: list(s.pension_employers),
    skills: list(s.skills),
    resumes: list(s.resumes).map(r => ({ file: String(r.file || ''), useFor: list(r.use_for), mentions: list(r.use_if_posting_mentions) })),
    screening: {
      perRun: number(s.screening?.jobs_per_run, 'screening.jobs_per_run', 20),
      minimumFit: number(s.screening?.minimum_fit, 'screening.minimum_fit', 70),
      maxPerCompany: number(s.screening?.max_per_company, 'screening.max_per_company', 1),
      maxYears: number(s.screening?.max_years_required, 'screening.max_years_required', 0),
      rules: list(s.screening?.rules),
      maxAgeDays: number(s.screening?.max_age_days, 'screening.max_age_days', 45),
    },
    applying: {
      maxPerRun: number(s.applying?.max_per_run, 'applying.max_per_run', 10),
      requireLetter: flag(s.applying?.require_cover_letter, 'applying.require_cover_letter', true),
    },
    answers: list(s.answers).map(a => {
      if (!a.asks || a.answer == null) throw new Error('config/search.yml: every entry under answers needs "asks" and "answer"');
      const answer = a.answer === true ? 'Yes' : a.answer === false ? 'No' : String(a.answer);
      return { asks: String(a.asks), answer, titles: list(a.for_titles), cap: flag(a.no_higher_than_posting, 'no_higher_than_posting', false) };
    }),
    holdIfAsked: list(s.hold_if_asked),
  };
}

function readYaml(path, example) {
  const file = fromRoot(path);
  if (!existsSync(file)) throw new Error(`${path} is missing. Copy ${example} to ${path} and fill it in.`);
  return parse(readFileSync(file, 'utf8'));
}

export const loadSettings = () => normalizeSettings(readYaml('config/search.yml', 'config/search.example.yml'));

export function loadProfile() {
  const all = readYaml('config/profile.yml', 'config/profile.example.yml') || {};
  const c = all.candidate || {};
  for (const key of ['full_name', 'email', 'phone']) {
    if (!c[key]) throw new Error(`config/profile.yml: candidate.${key} is missing`);
  }
  if (c.full_name === 'Jane Smith' || /@example\.com$/.test(c.email)) {
    throw new Error('config/profile.yml still has the example details. Put in your own first.');
  }
  const [first, ...rest] = String(c.full_name).trim().split(/\s+/);
  const link = v => (v ? (/^https?:/.test(v) ? v : `https://${v}`) : '');
  return {
    fullName: String(c.full_name).trim(),
    firstName: c.first_name || first,
    lastName: c.last_name || rest.join(' '),
    email: String(c.email), phone: String(c.phone), location: c.location || '',
    linkedin: link(c.linkedin), github: link(c.github), website: link(c.portfolio_url),
    company: c.current_company || '', title: c.current_title || '', country: all.location?.country || '',
  };
}
