import { countriesIn, countryKey, hasWord, isWorldwide } from './places.mjs';
import { describePay, salaryFromText } from './salary.mjs';

const plain = s => String(s || '').toLowerCase().replace(/[-_/,()|]+/g, ' ').replace(/\s+/g, ' ').trim();
const has = (text, phrase) => hasWord(plain(text), plain(phrase));
export const companyKey = c => String(c || '').toLowerCase().replace(/\b(inc|llc|ltd|gmbh|corp|co)\b\.?/g, '').replace(/[^\p{L}\p{N}]/gu, '');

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
    if (!s.location.keepUnclear) return 'location: does not say if it is remote';
    job.notes.push('check whether it is remote');
  } else if (!s.location.accept.includes(kind)) return `location: ${kind}`;

  if (kind && kind !== 'remote') {
    return s.location.cities.some(c => has(job.location, c)) ? null : 'location: outside your cities';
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
  if (s.never.companies.some(c => companyKey(c) === companyKey(job.company))) return 'never apply: company';
  const type = employmentType(job);
  if (type && s.never.types.includes(type)) return `never apply: ${type}`;
  const banned = s.never.words.find(w => has(`${job.role} ${job.company} ${job.description}`, w));
  if (banned) return `never apply: mentions "${banned}"`;
  if (s.screening.maxAgeDays && job.posted && now - Date.parse(job.posted) > s.screening.maxAgeDays * 864e5) return 'posted too long ago';
  return locationProblem(job, s) || salaryProblem(job, s);
}

/** Free ordering score, 0 to 100. Decides which jobs Claude reads first. */
export function rank(job, s, now = Date.now()) {
  const skills = s.skills.length ? s.skills.filter(k => has(job.description, k)).length / Math.min(s.skills.length, 8) : 0.5;
  const age = job.posted ? (now - Date.parse(job.posted)) / 864e5 : 30;
  return Math.round(Math.min(1, skills) * 60 + Math.max(0, 1 - age / 30) * 25 + (job.salary ? 10 : 0) + (job.notes?.length ? 0 : 5));
}

export function pickResume(role, s) {
  const r = s.resumes.find(x => x.useFor.some(w => has(role, w))) || (s.resumes.length === 1 ? s.resumes[0] : null);
  return r?.file || null;
}
