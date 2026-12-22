import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeSettings } from '../lib/config.mjs';
import { rejectReason } from '../lib/filters.mjs';
import { boardState } from '../lib/open.mjs';
import { SCHOOLS, georgiaUrl, kindFrom, parseGeorgiaRow, parsePeopleAdmin, parsePeopleAdminFeed, parseSmartRecruiters, parseWorkday, schoolWorkKind } from '../lib/schools.mjs';

test('work type', () => {
  assert.equal(kindFrom('Not eligible for remote'), 'onsite');
  assert.equal(kindFrom('Flexible/Hybrid'), 'hybrid');
  assert.equal(kindFrom('Fully Remote'), 'remote');
  assert.equal(kindFrom(''), null);
  assert.equal(schoolWorkKind('This position is not eligible for remote work.'), 'onsite');
  assert.equal(schoolWorkKind('This is a hybrid position.'), 'hybrid');
  assert.equal(schoolWorkKind('This is a fully remote job.'), 'remote');
  assert.equal(schoolWorkKind('Provides remote support to students.'), null);
});

test('Georgia results', () => {
  const r = parseGeorgiaRow('Systems Administrator\nJob ID\t123456\nLocation\tKennesaw Campus\nBusiness Unit\tKennesaw State University\nPosted Date\t12/01/2026');
  assert.deepEqual([r.role, r.key, r.location, r.site], ['Systems Administrator', '123456', 'Kennesaw Campus', '43000']);
  assert.match(georgiaUrl(r.site, r.key), /SiteId=43000&JobOpeningId=123456/);
  assert.equal(parseGeorgiaRow('X\nBusiness Unit\tUnknown College').site, null);
  assert.ok(SCHOOLS.georgiaSearchWords.length);
});

test('Workday, SmartRecruiters and PeopleAdmin postings', () => {
  const w = parseWorkday({ name: 'State U', host: 'stateu.wd1.myworkdayjobs.com', site: 'Staff' }, { jobPostingInfo: { jobReqId: 'R1', title: 'Admin', externalUrl: 'https://x/1', location: 'Remote', jobDescription: '<p>Hi</p>', startDate: '2026-12-01' } });
  assert.deepEqual([w.id, w.workKind, w.school, w.formUrl], ['wd-stateu-R1', 'remote', true, null]);
  assert.equal(parseWorkday({}, {}), null);
  const s = parseSmartRecruiters({ name: 'U', id: 'UniU' }, { id: '9', name: ' Admin ', location: { hybrid: true, fullLocation: 'Town' }, postingUrl: 'https://x/9' });
  assert.deepEqual([s.id, s.role, s.workKind], ['sr-uniu-9', 'Admin', 'hybrid']);
  const [e] = parsePeopleAdminFeed('<feed><entry><id>https://jobs.u.edu/postings/77</id><title>Admin</title><published>2026-12-01T00:00:00Z</published></entry></feed>');
  assert.equal(parsePeopleAdmin({ name: 'U', host: 'jobs.u.edu' }, e, '<h2>Posting Details</h2><p>This is a fully remote job.</p>').workKind, 'remote');
});

test('a school near home is kept when the work type is missing', () => {
  const settings = normalizeSettings({ titles: { want: ['admin'] }, location: { accept: ['remote', 'hybrid'], countries: ['United States'], cities: ['Denver'] } });
  const job = over => ({ id: 'x', company: 'U', role: 'Admin', location: 'Denver, CO', url: 'https://a.co/1', description: '', school: true, ...over });
  const near = job();
  assert.equal(rejectReason(near, settings), null);
  assert.match(near.notes.join(), /hybrid or remote/);
  assert.match(rejectReason(job({ location: 'Boston, MA' }), settings), /does not say/);
  assert.match(rejectReason(job({ school: false }), settings), /does not say/);
});

test('open check for school sites', async () => {
  const state = r => boardState({ id: 'a', apiUrl: 'https://x' }, async () => r);
  assert.equal(await state({ data: { jobPostingInfo: { canApply: true } } }), 'open');
  assert.equal(await state({ data: { active: false } }), 'closed');
  assert.equal(await state({ missing: true }), 'closed');
  assert.equal(await state({ error: 'HTTP 429' }), 'unclear');
});
