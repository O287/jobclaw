import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { normalizeSettings } from '../lib/config.mjs';
import { answerFor, isConfirmed, pickOption } from '../lib/form.mjs';
import { applyTo } from '../apply.mjs';
import { boardState, pageState } from '../lib/open.mjs';

// Local copies of the three form styles. Nothing here touches a real site.
const base = extra => `<form method="post" action="/sent" enctype="multipart/form-data">
  <label for="first_name">First Name*</label><input id="first_name" name="first" required>
  <label for="last_name">Last Name*</label><input id="last_name" name="last" required>
  <label for="email">Email*</label><input id="email" name="mail" type="text" aria-required="true">
  <div><label for="mgr">Emergency contact email</label><input id="mgr" name="mgr"></div>
  <label for="resume">Resume/CV*</label><input id="resume" name="resume" type="file" onchange="fetch('/upload',{method:'POST',body:this.files[0]}).catch(()=>{})">
  <label for="cover_letter">Cover Letter</label><input id="cover_letter" name="letter" type="file">
  ${extra}<button type="submit">Submit application</button></form>`;
const pages = {
  '/plain': base(''),
  '/combo': base(`<div class="field"><label id="cl">Are you legally authorized to work in the United States?*</label>
    <div class="select__control"><input role="combobox" aria-labelledby="cl" aria-required="true" oninput="o.hidden=false" onclick="o.hidden=false"></div>
    <div id="o" hidden><div role="option" onclick="pick('Yes')">Yes</div><div role="option" onclick="pick('No')">No</div></div></div>
    <input type="hidden" name="auth" id="auth"><script>function pick(v){auth.value=v;o.hidden=true}</script>`),
  '/essay': base('<label for="why">Why do you want to work here?*</label><textarea id="why" name="why" required></textarea>'),
  '/radio': base(`<fieldset><legend>Will you require sponsorship? *</legend><label><input type="radio" name="s" value="1" required>Yes</label><label><input type="radio" name="s" value="0" required>No</label></fieldset>
    <fieldset><legend>Gender</legend><label><input type="radio" name="g" value="f">Female</label></fieldset>`),
  '/yesno': base(`<div class="field"><label class="title _required_1">Are you authorized to work in the US?</label><div><button type="button" onclick="this.className='_active';yn.value='Yes'">Yes</button><button type="button">No</button><input type="checkbox" name="cb" style="opacity:0"></div></div><input type="hidden" id="yn" name="yn">`),
  '/consent': base('<label><input type="checkbox" name="ok" required> I agree to the privacy notice</label>'),
  '/captcha': base('<iframe src="/x?https://hcaptcha.com/captcha" width="300" height="80"></iframe>'),
  '/later': base('').replace('action="/sent"', `onsubmit="event.preventDefault();document.body.insertAdjacentHTML('beforeend','<iframe src=&quot;/x?https://hcaptcha.com/&quot; width=300 height=300></iframe>')"`),
  '/salary': base('<label for="sal">What is your current salary?</label><input id="sal" name="sal">'),
  '/wiped': base('<script>setTimeout(()=>{first_name.value=""},1000)</script>'),
  '/wiping': base('<script>setInterval(()=>{first_name.value=""},50)</script>'),
  '/city': base(`<div class="field"><label id="ll">Location (City)*</label>
    <div class="select__control"><input role="combobox" id="candidate-location" aria-labelledby="ll" aria-required="true" oninput="setTimeout(()=>{c.hidden=false},900)"></div>
    <div id="c" hidden><div role="option" onclick="put('NY')">Denver, New York, United States</div><div role="option" onclick="put('CO')">Denver, Colorado, United States</div></div></div>
    <input type="hidden" name="city" id="city"><script>function put(v){city.value=v;c.hidden=true}</script>`),
  '/silent': base('').replace('action="/sent"', 'onsubmit="event.preventDefault()"'),
  '/login': '<input type="email"><input type="password">',
  '/gone': '<p>This job is no longer available.</p>',
};

const dir = mkdtempSync(join(tmpdir(), 'jobclaw-'));
const resume = join(dir, 'my-resume.pdf'), letter = join(dir, 'letter.pdf'), letterTxt = join(dir, 'letter.txt');
let server, origin, browser, posts;
before(async () => {
  writeFileSync(resume, 'RESUME-BYTES'); writeFileSync(letter, 'LETTER-BYTES'); writeFileSync(letterTxt, 'Dear team');
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; }).on('end', () => {
      if (req.method === 'POST') posts.push({ url: req.url, body });
      res.setHeader('content-type', 'text/html');
      res.end(req.url === '/sent' ? 'Thank you for applying!' : pages[req.url] || '');
    });
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.JOBCLAW_CHROMIUM });
});
after(async () => { await browser?.close(); server?.close(); });

const me = { firstName: 'Ann', lastName: 'Lee', fullName: 'Ann Lee', email: 'ann@test.invalid', phone: '555', location: 'Denver, CO' };
const settings = normalizeSettings({
  titles: { want: ['x'] }, location: { accept: ['remote'], countries: ['United States'] },
  answers: [{ asks: 'authorized to work', answer: true }, { asks: 'require sponsorship', answer: false },
    { asks: 'desired salary', answer: 95000, for_titles: ['research'], no_higher_than_posting: true }, { asks: 'desired salary', answer: 80000, for_titles: ['coordinator'] }],
  hold_if_asked: ['current salary'],
});
async function run(path, submit = false, state = 'open') {
  posts = [];
  const page = await browser.newPage();
  const steps = [];
  const job = { formUrl: origin + path, resume, letterPdf: letter, letterTxt };
  const r = await applyTo(page, job, { me, settings, submit, allowed: () => true, stateOf: async () => state, wait: 2500, beforeSend: () => steps.push(posts.filter(p => p.url === '/sent').length) });
  await page.close();
  return { ...r, steps };
}

test('a practice run fills the form and sends nothing at all', async () => {
  for (const p of ['/plain', '/combo', '/radio', '/yesno']) {
    const r = await run(p);
    assert.equal(r.practice, 'ready', `${p}: ${r.reason}`);
    assert.deepEqual(posts, [], p);
  }
});

test('sending attaches the resume and the letter, and is recorded first', async () => {
  const r = await run('/combo', true);
  assert.equal(r.status, 'submitted', r.reason);
  assert.deepEqual(r.steps, [0]);
  const { body } = posts.find(p => p.url === '/sent');
  for (const part of ['RESUME-BYTES', 'LETTER-BYTES', 'Ann', 'ann@test.invalid']) assert.ok(body.includes(part), part);
  assert.match(body, /name="auth"\r\n\r\nYes/);
  assert.match(body, /name="mgr"\r\n\r\n\r\n/); // someone else's email is left blank
  assert.equal(readFileSync(resume, 'utf8'), 'RESUME-BYTES');
});

test('answers radio and yes/no button questions', async () => {
  await run('/radio', true);
  assert.match(posts.at(-1).body, /name="s"\r\n\r\n0/);
  assert.doesNotMatch(posts.at(-1).body, /name="g"/);
  await run('/yesno', true);
  assert.match(posts.at(-1).body, /name="yn"\r\n\r\nYes/);
});

test('anything needing a person is held and not sent', async () => {
  for (const [p, re] of [['/essay', /Why do you want/], ['/consent', /privacy notice/], ['/captcha', /CAPTCHA/], ['/salary', /current salary/], ['/login', /account/]]) {
    const r = await run(p, true);
    assert.equal(r.status, 'manual', p);
    assert.match(r.reason, re);
    assert.deepEqual(r.steps, [], p);
  }
  assert.match((await run('/later', true)).reason, /CAPTCHA/);
  assert.equal((await run('/gone', true)).status, 'closed');
});

test('a box the page empties is filled again, or the job is held', async () => {
  assert.equal((await run('/wiped', true)).status, 'submitted');
  assert.match(posts.find(p => p.url === '/sent').body, /name="first"\r\n\r\nAnn/);
  const r = await run('/wiping', true);
  assert.equal(r.status, 'manual');
  assert.match(r.reason, /First Name/);
  assert.equal(posts.filter(p => p.url === '/sent').length, 0);
});

test('picks the city in the right state', async () => {
  await run('/city', true);
  assert.match(posts.find(p => p.url === '/sent').body, /name="city"\r\n\r\nCO/);
});

test('an unconfirmed send is never reported as sent', async () => {
  const r = await run('/silent', true);
  assert.deepEqual([r.status, r.maybeSent], ['manual', true]);
});

test('closed and unclear jobs are never applied to', async () => {
  for (const [state, status] of [['closed', 'closed'], ['unclear', 'manual']]) {
    const r = await run('/plain', true, state);
    assert.deepEqual([r.status, r.steps, posts], [status, [], []]);
  }
  const at = (board, id, reply) => boardState({ board, id }, async () => reply);
  assert.equal(await at('greenhouse/acme', 'gh-acme-5', { data: { id: 5 } }), 'open');
  assert.equal(await at('lever/acme-co', 'lv-acme-co-q', { missing: true }), 'closed');
  assert.equal(await at('lever/acme', 'lv-acme-q', { error: 'HTTP 500' }), 'unclear');
  assert.equal(await at('ashby/acme', 'as-acme-q', { data: { jobs: [{ id: 'other' }] } }), 'closed');
  assert.equal(await at(undefined, 'remoteok-1', {}), 'unclear');
  const page = over => pageState({ status: 200, text: 'Support Manager. About the job', role: 'Support Manager', applyButton: true, sameJob: true, ...over });
  assert.equal(page({}), 'open');
  assert.equal(page({ url: 'https://x.co/jobs?listing_not_found=true', sameJob: false }), 'closed');
  assert.equal(page({ text: 'This job is no longer available' }), 'closed');
  for (const o of [{ applyButton: false }, { sameJob: false }, { status: 403 }, { text: 'Search all jobs' }]) assert.equal(page(o), 'unclear');
});

test('unknown sites are refused', async () => {
  const page = await browser.newPage();
  const r = await applyTo(page, { formUrl: 'https://greenhouse.io.evil.test/x' }, { me, settings, submit: true });
  assert.equal(r.status, 'manual');
  await page.close();
});

test('answers are not stretched to fit', () => {
  const ask = label => answerFor({ kind: 'choice', label }, me, settings);
  assert.equal(ask('Are you authorized to work in the US?').value, 'Yes');
  assert.match(ask('Are you authorized to work in Canada?').problem, /another country/);
  assert.match(ask('Are you authorized to work here, or will you require sponsorship?').problem, /disagree/);
  assert.deepEqual(ask('Do you have a disability?'), {});
  const pay = (role, salary) => answerFor({ kind: 'text', label: 'Desired salary' }, me, settings, { role, salary });
  assert.deepEqual([pay('Research Analyst').value, pay('Office Coordinator').value], ['95000', '80000']);
  assert.equal(pay('Research Analyst', { min: 1, max: 90000, currency: 'USD' }).value, '90000');
  assert.match(pay('Research Coordinator').problem, /disagree/);
  assert.equal(pickOption([{ label: 'No' }, { label: 'Not sure' }], 'No').label, 'No');
  assert.equal(pickOption([{ label: 'Yes, now' }, { label: 'Yes, later' }], 'Yes'), null);
  assert.equal(isConfirmed('Submit your application. Thank you for your interest.'), false);
});
