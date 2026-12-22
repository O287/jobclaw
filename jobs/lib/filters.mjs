import { countriesIn, countryKey, hasWord, isWorldwide } from './places.mjs';
import { describePay, salaryFromText } from './salary.mjs';

const plain = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[-_/,()|]+/g, ' ').replace(/\s+/g, ' ').trim();
export const has = (text, phrase) => hasWord(plain(text), plain(phrase));
export const companyKey = c => String(c || '').toLowerCase().replace(/\b(inc|llc|ltd|gmbh|corp|co)\b\.?/g, '').replace(/[^\p{L}\p{N}]/gu, '');

/** Matches "Acme" to "Acme, Inc." and "Acme Federal", but not to "Acmetric". */
export const isCompany = (name, listed) => companyKey(name) === companyKey(listed) || has(name, listed);

/** Days a week in the office, or null when the posting does not say. */
export function officeDays(text) {
  const n = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  const m = /\b(\d|one|two|three|four|five)(?:\s*(?:-|–|to|or)\s*(\d|one|two|three|four|five))?\s*(?:\(\d\)\s*)?days?\s*(?:a|per|\/|each)?\s*week\b[^.\n]{0,40}\b(?:office|on-?site|in[- ]person|campus)|\b(?:office|on-?site|in[- ]person|campus)\b[^.\n]{0,40}?\b(\d|one|two|three|four|five)(?:\s*(?:-|–|to|or)\s*(\d|one|two|three|four|five))?\s*days?\s*(?:a|per|\/|each)?\s*week/i.exec(text || '');
  if (!m) return null;
  const v = (m[2] || m[1] || m[4] || m[3]).toLowerCase();
  return n[v] || Number(v);
}

/** remote, hybrid, onsite, or null when the posting does not say. */
export function workKind(job) {
  if (job.workKind) return job.workKind;
  const where = `${job.location} ${job.role}`;
  if (/\bhybrid\b/i.test(where)) return 'hybrid';
  if (/\b(remote|work from home|wfh|distributed|anywhere|home[- ]based)\b/i.test(where) && !/\b(not|no|non)[- ]remote\b/i.test(where)) return 'remote';
  if (/\b(on-?site|in[- ]office|in[- ]person)\b/i.test(where)) return 'onsite';
  const d = job.description || '';
  if (/\bhybrid (role|position|work|schedule|environment|model)|\b\d days?( a| per|\/)? ?week (in|at|from) (the|our) office/i.test(d)) return 'hybrid';
  if (/\b(this|the) (role|position|job) is (a )?(fully |100% |completely )?remote|\b(fully|100%) remote (role|position|job|opportunity)/i.test(d)) return 'remote';
  return null;
}

function employmentType(job) {
  const t = `${job.employmentType || ''} ${job.role}`;
  if (/\bintern(ship)?\b/i.test(t)) return 'internship';
  if (/part[- ]?time/i.test(t)) return 'part-time';
  if (/temporary|seasonal|\btemp\b/i.test(t)) return 'temporary';
  if (/contract(or)?\b|freelance|fixed[- ]term/i.test(t) && !/contracts? (manager|administrator|specialist|analyst|negotiator|counsel)/i.test(t)) return 'contract';
  if (/full[- ]?time|permanent|regular/i.test(t)) return 'full-time';
  return null;
}

/** Instructions in the posting that only a person can follow. */
export function humanStep(description) {
  const d = String(description || '');
  const steps = [
    [/(send|email|submit|forward)\b[^.]{0,60}\b(resume|cv|cover letter|application|portfolio)\b[^.]{0,60}\S+@\S+\.\w+/i, 'asks for an application by email'],
    [/(record|submit|include|send|attach)\b[^.]{0,50}\b(loom|video (introduction|intro|cover letter|of yourself|response))/i, 'asks for a video'],
    [/\b(include|mention|use|put|write|start)\b[^.]{0,40}\b(word|phrase|code ?word|subject line)\b[^.]{0,60}\b(application|cover letter|subject|resume)/i, 'has special instructions for applicants'],
    [/\b(do not|don't|please refrain from)\b[^.]{0,30}\bus(e|ing)\b[^.]{0,20}\b(ai|chatgpt|llms?|automated)\b[^.]{0,60}\bappl/i, 'asks applicants not to use AI'],
    [/\b(ai[- ](generated|assisted)|automated) applications?\b[^.]{0,60}\b(not|reject|disqualif)/i, 'asks applicants not to use AI'],
  ];
  return steps.find(([re]) => re.test(d))?.[1] || null;
}

function locationProblem(job, s) {
  const kind = workKind(job);
  job.workKind = kind;
  if (!kind) {
    // Schools often leave the work type out, so one close to home is worth a look.
    if (job.school && s.location.cities.some(c => has(job.location, c))) { job.notes.push('check whether it is hybrid or remote'); return null; }
    if (!s.location.keepUnclear) return 'location: does not say if it is remote';
    job.notes.push('check whether it is remote');
  } else if (!s.location.accept.includes(kind)) return `location: ${kind}`;

  if (kind && kind !== 'remote') {
    if (!s.location.cities.some(c => has(job.location, c))) {
      if (!s.location.checkPlaces.some(c => has(job.location, c))) return 'location: outside your cities';
      job.checkPlace = true;
    }
    if (kind === 'hybrid') {
      const days = officeDays(job.description);
      if (days > s.location.maxOfficeDays) return `location: more than ${s.location.maxOfficeDays} office days a week`;
      if (days == null) job.notes.push('check how many office days a week');
    }
    return null;
  }
  if (!s.location.countries.length) return null;
  const mine = s.location.countries.map(countryKey);
  const where = `${job.location} ; ${/\b(remote|based|only)\b/i.test(job.role) ? job.role : ''}`;
  const named = countriesIn(where);
  if ([...named].some(c => mine.includes(c)) || s.location.countries.some(c => has(where, c))) return null;
  if (named.size) return 'location: remote, but limited to another country';
  const leftover = plain(job.location).replace(/\b(fully|100%|remote|first|friendly|work|from|home|wfh|distributed|flexible|any|location|us|based|only|or|and|the)\b/g, '').replace(/[^\p{L}]/gu, '');
  if (leftover && !isWorldwide(job.location)) job.notes.push(`check that "${job.location}" includes your country`);
  return null;
}

function salaryProblem(job, s) {
  job.salary ||= salaryFromText(job.description);
  job.pay = describePay(job.salary);
  if (!s.salary.minimum && !s.salary.maximum && s.salary.keepUnlisted) return null;
  if (!job.salary) return s.salary.keepUnlisted ? null : 'salary: not listed';
  if (job.salary.currency !== s.salary.currency) {
    if (!s.salary.keepUnlisted) return 'salary: in another currency';
    job.notes.push('pay is in another currency');
    return null;
  }
  if (s.salary.minimum && job.salary.max < s.salary.minimum && (job.school || s.pensionEmployers.some(p => has(job.company, p)))) {
    job.pension = true;
    return null;
  }
  if (s.salary.minimum && job.salary.max < s.salary.minimum) return 'salary: below your minimum';
  if (s.salary.maximum && job.salary.min > s.salary.maximum) return 'salary: above your maximum';
  return null;
}

export const titleWanted = (role, s) => s.titles.want.some(t => has(role, t));

/**
 * Applies the free rules to one job. Returns the reason it was dropped, or null
 * to keep it. Adds workKind, pay and notes to the job as it goes.
 */
export function rejectReason(job, s, now = Date.now()) {
  job.notes ||= [];
  if (!titleWanted(job.role, s)) return 'title: not one you want';
  if (s.titles.avoid.some(t => has(job.role, t))) return 'title: on your avoid list';
  if (s.never.companies.some(c => isCompany(job.company, c))) return 'never apply: company';
  const type = employmentType(job);
  if (type && s.never.types.includes(type)) return `never apply: ${type}`;
  const banned = s.never.words.find(w => has(`${job.role} ${job.company} ${job.description}`, w));
  if (banned) return `never apply: mentions "${banned}"`;
  if (s.screening.maxAgeDays && job.posted && now - Date.parse(job.posted) > s.screening.maxAgeDays * 864e5) return 'posted too long ago';
  if (s.screening.maxYears && yearsRequired(job.description) > s.screening.maxYears) return `experience: asks for more than ${s.screening.maxYears} years`;
  return locationProblem(job, s) || salaryProblem(job, s);
}

/**
 * The lowest number of years the posting asks for, or 0. Taking the lowest is
 * deliberate: "10 years, or 5 with a degree" should stay in.
 */
export function yearsRequired(text) {
  const all = [...String(text || '').matchAll(/\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)\b(?=[^.\n]{0,60}\b(?:experience|working|administering|managing|in|with)\b)/gi)]
    .map(m => Number(m[1])).filter(n => n > 0 && n <= 25);
  return all.length ? Math.min(...all) : 0;
}

/** Free ordering score. Higher is better. Decides which jobs Claude reads first. */
export function rank(job, s, now = Date.now()) {
  const skills = s.skills.length ? s.skills.filter(k => has(job.description, k)).length / Math.min(s.skills.length, 8) : 0.5;
  const age = job.posted ? (now - Date.parse(job.posted)) / 864e5 : 30;
  // Higher pay ranks higher, up to the goal. Unlisted pay sits in the middle.
  const known = job.salary && job.salary.currency === s.salary.currency;
  const pay = !s.salary.goal ? 0.5 : known ? Math.min(1, Math.max(0, job.salary.max - s.salary.minimum) / Math.max(1, s.salary.goal - s.salary.minimum)) : 0.3;
  return Math.round(Math.min(1, skills) * 50 + Math.max(0, 1 - age / 30) * 15 + pay * 30 + (job.notes?.length ? 0 : 5) + (job.workKind === 'remote' ? 10 : 0));
}

/** Why the person wants or needs to handle this job, or null. */
export function holdReason(job, s) {
  if (s.applyMyself.some(c => isCompany(job.company, c))) return 'you want to apply to this company yourself';
  if (job.pension) return 'pays under your minimum, but may offer a pension';
  if (job.checkPlace) return 'check where the office is';
  return job.human || (!job.formUrl && 'apply through the company site') || null;
}

export function pickResume(role, s, description = '') {
  const r = s.resumes.find(x => x.mentions.some(w => has(`${role} ${description}`, w)))
    || s.resumes.find(x => x.useFor.some(w => has(role, w))) || (s.resumes.length === 1 ? s.resumes[0] : null);
  return r?.file || null;
}
