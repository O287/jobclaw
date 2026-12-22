import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeSettings } from '../lib/config.mjs';
import { holdReason, humanStep, pickResume, rank, rejectReason, workKind, yearsRequired } from '../lib/filters.mjs';
import { countriesIn } from '../lib/places.mjs';
import { salaryFromText } from '../lib/salary.mjs';
import { brief } from '../lib/brief.mjs';
import { parseAshby, parseGreenhouse, parseLever, JOB_BOARDS } from '../lib/sources.mjs';
import { mergeJobs } from '../find.mjs';
import { applyScores } from '../screen.mjs';

const settings = (over = {}) => normalizeSettings({
  titles: { want: ['support manager'], avoid: ['senior'] },
  location: { accept: ['remote'], countries: ['United States'] },
  salary: { minimum: 80000 }, ...over,
});
const job = (over = {}) => ({ id: 'x', company: 'Acme', role: 'Support Manager', location: 'Remote - US', url: 'https://a.co/1', description: '', ...over });
const why = (j, s = settings()) => rejectReason(job(j), s);

test('titles', () => {
  assert.equal(why({}), null);
  assert.equal(why({ role: 'Customer Support-Manager, East' }), null);
  assert.match(why({ role: 'Engineer' }), /not one you want/);
  assert.match(why({ role: 'Senior Support Manager' }), /avoid/);
});

test('work location', () => {
  assert.match(why({ location: 'New York, NY' }), /does not say/);
  assert.match(why({ location: 'Hybrid - Boston' }), /hybrid/);
  assert.match(why({ location: 'Remote', workKind: 'onsite' }), /onsite/);
  assert.match(why({ location: 'Remote - Germany' }), /another country/);
  assert.match(why({ location: 'Remote, EMEA' }), /another country/);
  for (const ok of ['Remote', 'Remote - California', 'Remote (Austin, TX)', 'Remote, North America', 'Remote - Worldwide', 'Remote; Canada; United States']) assert.equal(why({ location: ok }), null, ok);
  const j = job({ location: 'Remote - Zubrowka' });
  assert.equal(rejectReason(j, settings()), null);
  assert.match(j.notes[0], /Zubrowka/);
  const near = settings({ location: { accept: ['remote', 'hybrid'], countries: ['United States'], cities: ['Denver'] } });
  assert.equal(why({ location: 'Denver, CO (Hybrid)' }, near), null);
  assert.match(why({ location: 'Boston (Hybrid)' }, near), /outside your cities/);
  assert.equal(workKind(job({ location: 'Chicago', description: 'This is a fully remote role.' })), 'remote');
});

test('countries are not confused with other words', () => {
  assert.deepEqual([...countriesIn('Join us, work with us')], []);
  assert.deepEqual([...countriesIn('New Mexico')], ['united states']);
  assert.deepEqual([...countriesIn('Toronto, Canada')], ['canada']);
  assert.deepEqual([...countriesIn('Brazil; Virgin Islands, U.S.')], ['brazil']);
});

test('salary text', () => {
  const s = t => { const r = salaryFromText(t); return r && [r.min, r.max, r.currency]; };
  assert.deepEqual(s('The range is $90,000 - $120,000 per year.'), [90000, 120000, 'USD']);
  assert.deepEqual(s('$120-150K base'), [120000, 150000, 'USD']);
  assert.deepEqual(s('Pay: $30.00/hr to $40.00/hr'), [62400, 83200, 'USD']);
  assert.deepEqual(s('£50,000–£60,000'), [50000, 60000, 'GBP']);
  assert.deepEqual(s('CA$90,000 - CA$100,000'), [90000, 100000, 'CAD']);
  assert.deepEqual(s('Base salary $95,000'), [95000, 95000, 'USD']);
  assert.deepEqual(s('Zone A: $100,000 - $130,000. Zone B: $90,000 - $110,000.'), [90000, 130000, 'USD']);
  for (const none of ['We raised $50,000,000', 'raised $20M to $30M', 'a $1,500 annual stipend', '401k match', 'manage a budget of $100,000 - $200,000', 'no pay here']) assert.equal(s(none), null, none);
});

test('salary limits', () => {
  assert.match(why({ description: 'Salary: $50,000 - $70,000' }), /below/);
  assert.equal(why({ description: 'Salary: $70,000 - $90,000' }), null);
  assert.equal(why({}), null);
  assert.match(why({}, settings({ salary: { minimum: 80000, keep_unlisted: false } })), /not listed/);
  assert.match(why({ description: 'Salary: $200,000 - $220,000' }, settings({ salary: { maximum: 150000 } })), /above/);
});

test('never apply', () => {
  const s = settings({ never_apply: { companies: ['ACME, Inc.'], words: ['crypto'], employment_types: ['contract'] } });
  assert.match(why({}, s), /company/);
  assert.match(why({ company: 'B', description: 'A crypto exchange' }, s), /crypto/);
  assert.equal(why({ company: 'B', description: 'cryptography' }, s), null);
  assert.match(why({ company: 'B', employmentType: 'Contract' }, s), /contract/);
});

test('hybrid distance and days, companies to avoid or handle yourself, pensions', () => {
  const s = settings({ location: { accept: ['remote', 'hybrid'], countries: ['United States'], cities: ['Denver'], check_places: ['front range'], max_office_days: 2 },
    never_apply: { companies: ['Northwind Clinic Software'] }, apply_myself: { companies: ['Contoso'] }, pension_employers: ['university'] });
  const hybrid = d => why({ location: 'Denver, CO (Hybrid)', description: d }, s);
  assert.equal(hybrid('Two days per week in the office.'), null);
  assert.match(hybrid('On-site 3 days a week.'), /office days/);
  assert.match(hybrid('2-3 days per week in our office'), /office days/);
  assert.match(why({ company: 'Northwind Clinic Software, LLC' }, s), /company/);
  const vague = job({ location: 'Front Range (Hybrid)' });
  assert.equal(rejectReason(vague, s), null);
  assert.match(holdReason(vague, s), /office/);
  const cgi = { ...job({ id: 'c', company: 'Contoso Federal', formUrl: 'https://jobs.lever.co/c' }), status: 'new' };
  applyScores({ c: cgi }, [{ id: 'c', fit: 90, reason: 'r' }], s);
  assert.deepEqual([cgi.status, cgi.reason], ['manual', 'you want to apply to this company yourself']);
  const low = job({ company: 'Example State University', description: 'Salary: $60,000 - $70,000' });
  assert.equal(rejectReason(low, s), null);
  assert.equal(low.pension, true);
  assert.match(why({ description: 'Salary: $60,000 - $70,000' }, s), /below/);
});

test('settings mistakes are reported', () => {
  assert.throws(() => settings({ location: { accept: ['remot'] } }), /accept/);
  assert.throws(() => settings({ titles: { want: ['REPLACE ME'] } }), /titles.want/);
  assert.throws(() => settings({ salary: { minimum: 'lots' } }), /number/);
  assert.throws(() => settings({ location: { accept: ['hybrid'] } }), /cities/);
});

test('steps only a person can do', () => {
  assert.match(humanStep('Please send your resume to jobs@acme.com'), /email/);
  assert.match(humanStep('Record a short Loom about you'), /video/);
  assert.match(humanStep('Include the word "banana" in your application'), /special/);
  assert.equal(humanStep('You will email customers and record notes. Contact legal@acme.com.'), null);
});

test('reading each site', () => {
  const g = parseGreenhouse('acme', { jobs: [{ id: 5, title: 'T', absolute_url: 'https://acme.com/j?gh_jid=5', location: { name: 'Remote' }, content: '&lt;p&gt;Pay &amp;amp; more&lt;/p&gt;&lt;ul&gt;&lt;li&gt;One&lt;/li&gt;&lt;/ul&gt;' }] })[0];
  assert.equal(g.description, 'Pay & more\n- One');
  assert.match(g.formUrl, /for=acme&token=5/);
  const a = parseAshby('acme', { jobs: [{ id: 'q', title: 'T', employmentType: 'FullTime', isRemote: true, compensation: { summaryComponents: [{ compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 1e5, maxValue: 2e5 }] } }, { id: 'z', title: 'Hidden', isListed: false }] });
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].salary.max, a[0].workKind, a[0].employmentType], [200000, 'remote', 'Full-Time']);
  const l = parseLever('acme', [{ id: 'q', text: 'T', hostedUrl: 'https://jobs.lever.co/acme/q', workplaceType: 'hybrid', categories: { location: 'X' }, salaryRange: { min: 40, max: 50, interval: 'per-hour-wage', currency: 'USD' } }])[0];
  assert.deepEqual([l.salary.max, l.workKind, l.formUrl], [104000, 'hybrid', 'https://jobs.lever.co/acme/q/apply']);
  assert.equal(JOB_BOARDS.remoteok.parse([{ legal: 'x' }, { id: 1, position: 'T', company: 'C', url: 'https://remoteok.com/1' }]).length, 1);
});

test('job board jobs with long addresses keep separate ids', () => {
  const base = 'https://himalayas.app/companies/a-very-long-company-name-that-goes-on-and-on/jobs/';
  const ids = JOB_BOARDS.himalayas.parse({ jobs: ['one', 'two'].map(x => ({ guid: base + x, title: 'T', companyName: 'C' })) }).map(j => j.id);
  assert.notEqual(ids[0], ids[1]);
});

test('merging keeps one job per company and never revives old ones', () => {
  const s = settings({ salary: {} });
  const jobs = { old: { ...job({ id: 'old', company: 'Done Co' }), status: 'submitted' } };
  const board = { ...job({ id: 'b', url: 'https://remoteok.com/b' }) };
  const own = { ...job({ id: 'a', formUrl: 'https://jobs.lever.co/a' }) };
  const { added } = mergeJobs(jobs, [board, own, job({ id: 'old', company: 'Done Co' }), job({ id: 'n', company: 'Done Co' }), job({ id: 'bad', company: 'Z', url: 'javascript:alert(1)' })], s);
  assert.deepEqual(added.map(j => j.id), ['a']);
  assert.equal(jobs.old.status, 'submitted');
});

test('a scored job moves to the company\'s own board when it is found there', () => {
  const jobs = { b: { ...job({ id: 'b' }), status: 'manual', fit: 80, resume: 'r.pdf' } };
  mergeJobs(jobs, [job({ id: 'a', formUrl: 'https://jobs.lever.co/a' })], settings());
  assert.deepEqual(Object.values(jobs).map(j => [j.id, j.status, j.fit, j.resume]), [['a', 'strong', 80, 'r.pdf']]);
});

test('fit scores route jobs, and one mistake saves nothing', () => {
  const s = settings({ resumes: [{ file: 'resumes/a.pdf', use_for: ['support'] }, { file: 'resumes/b.pdf' }] });
  const mk = () => Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, { ...job({ id, formUrl: 'https://jobs.lever.co/a' }), status: 'new' }]));
  const jobs = mk();
  jobs.c.formUrl = null; jobs.d.human = 'asks for a video';
  applyScores(jobs, [{ id: 'a', fit: 90, reason: 'r' }, { id: 'b', fit: 10, reason: 'r' }, { id: 'c', fit: 90, reason: 'r' }, { id: 'd', fit: 90, reason: 'r' }], s);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(i => jobs[i].status), ['strong', 'weak', 'manual', 'manual']);
  const two = mk();
  assert.throws(() => applyScores(two, [{ id: 'a', fit: 90, reason: 'r' }, { id: 'b', fit: 900, reason: 'r' }], s), /0 to 100/);
  assert.equal(two.a.status, 'new');
  assert.equal(pickResume('Support Manager', s), 'resumes/a.pdf');
  assert.equal(pickResume('Other', s), null);
});

test('years, pay goal and resume by posting text', () => {
  assert.equal(yearsRequired('10+ years of experience, or 5 years of experience with a degree'), 5);
  assert.equal(yearsRequired('Founded 12 years ago.'), 0);
  assert.match(why({ description: 'Requires 10+ years of experience' }, settings({ screening: { max_years_required: 9 } })), /experience/);
  const s = settings({ salary: { minimum: 100000, goal: 200000 }, resumes: [{ file: 'a' , use_for: ['support'] }, { file: 'b', use_if_posting_mentions: ['clearance'] }] });
  const paid = max => rank(job({ salary: { min: 1, max, currency: 'USD' } }), s);
  assert.ok(paid(190000) > paid(120000));
  assert.equal(pickResume('Support Manager', s, 'Secret clearance required'), 'b');
  assert.equal(pickResume('Support Manager', s, ''), 'a');
  assert.equal(why({ role: 'Research & Insights Analyst' }, settings({ titles: { want: ['research and insights'] } })), null);
});

test('brief keeps requirements and drops benefits', () => {
  const t = brief(`About us\n${'We are great. '.repeat(80)}\nRequirements\n- Five years of support\nAbout Acme\n${'We ship boxes worldwide. '.repeat(60)}\nYou should have\n- Zendesk and ticketing skills\nBenefits\n- Dental.`);
  assert.match(t, /Zendesk/);
  assert.match(t, /Five years/);
  assert.doesNotMatch(t, /Dental|great|boxes/);
});
