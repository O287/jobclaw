import { has } from './filters.mjs';
import { countriesIn, countryKey, stateName } from './places.mjs';

/*
 * Fills an application form from the person's own details and saved answers.
 * It never guesses. Any required question it has no answer for is reported, and
 * the job goes to the person instead.
 */

const tidy = s => String(s || '').replace(/[*✱]/g, ' ').replace(/\((required|optional)\)/gi, ' ').replace(/\s+/g, ' ').trim();
const same = s => tidy(s).toLowerCase().replace(/[.!]$/, '');

/** Reads every question on the page. Runs inside the browser. */
function readFields() {
  const visible = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0;
  const text = el => (el?.innerText || el?.textContent || '').trim();
  const labelOf = el => {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(i => text(document.getElementById(i))).filter(Boolean).join(' ');
    return by || text(el.labels?.[0]) || el.getAttribute('aria-label') || '';
  };
  // The question printed above an answer that has no label of its own.
  const questionOf = el => {
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend) return text(legend);
    let box = el.parentElement;
    for (let i = 0; box && i < 6 && box.tagName !== 'FORM' && box.tagName !== 'BODY'; i++, box = box.parentElement) {
      const q = [...box.querySelectorAll('label, legend, [class*="question"], [class*="label"], [class*="title"], h3, h4')]
        .find(x => !x.contains(el) && !x.querySelector('input,select,textarea') && text(x) && !(x.htmlFor && document.getElementById(x.htmlFor)?.matches('[type=radio],[type=checkbox]')));
      if (q) return text(q);
    }
    return '';
  };
  const marked = (el, label) => {
    if (el.required || el.getAttribute('aria-required') === 'true' || /[*✱]|\(required\)/i.test(label)) return true;
    const l = el.labels?.[0] || el.closest('fieldset')?.querySelector('legend') || el.closest('[class*="field"],[class*="question"]')?.querySelector('label');
    return !!l && (/(^|[^a-z])required/i.test(String(l.className)) || !!l.querySelector('[class*="required"], .asterisk'));
  };
  let n = 0;
  const tag = el => { el.dataset.jc ||= `${performance.now()}-${n++}`; return el.dataset.jc; };
  const out = [], groups = new Map();

  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = el.tagName === 'INPUT' ? el.type : el.tagName.toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(type) || el.disabled) continue;
    if (/recaptcha|captcha/i.test(`${el.name} ${el.id}`)) continue;
    if (type === 'radio' || type === 'checkbox') {
      const yesNo = [...(el.parentElement?.querySelectorAll('button') || [])].filter(b => /^(yes|no)$/i.test(text(b)));
      if (yesNo.length === 2) {
        const label = questionOf(el.parentElement) || labelOf(el);
        out.push({ kind: 'choice', key: tag(el), label, name: el.name, required: marked(el, label), filled: yesNo.some(b => /active|selected/i.test(b.className) || b.getAttribute('aria-pressed') === 'true'), options: yesNo.map(b => ({ key: tag(b), label: text(b) })) });
        continue;
      }
      if (!visible(el) && !(el.labels?.[0] && visible(el.labels[0]))) continue;
      const box = el.closest('fieldset, [role="radiogroup"], [role="group"]');
      const id = el.name && type === 'radio' ? `${el.form ? tag(el.form) : ''}/${el.name}` : box ? tag(box) : el.name ? `c/${el.name}` : tag(el);
      if (!groups.has(id)) {
        const g = { kind: 'choice', key: tag(el), multiple: type === 'checkbox', name: el.name, options: [], filled: false, required: false, question: questionOf(el) };
        groups.set(id, g);
        out.push(g);
      }
      const g = groups.get(id);
      const label = labelOf(el) || el.value;
      g.options.push({ key: tag(el), label });
      g.filled ||= el.checked;
      g.required ||= marked(el, g.question) || (type === 'checkbox' && /[*✱]/.test(label));
      continue;
    }
    if (type !== 'file' && !visible(el)) continue;
    const label = labelOf(el) || questionOf(el) || el.placeholder || '';
    const combo = el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox';
    const shown = combo && el.closest('[class*="control"]')?.querySelector('[class*="single-value"],[class*="multi-value"],[class*="singleValue"]');
    out.push({
      kind: type === 'file' ? 'file' : type === 'select' ? 'select' : combo ? 'combo' : 'text',
      key: tag(el), label, name: el.name || '', id: el.id || '', type, required: marked(el, label),
      filled: type === 'file' ? el.files.length > 0 : !!(el.value || shown),
      options: type === 'select' ? [...el.options].filter(o => o.value).map(o => ({ value: o.value, label: text(o) })) : undefined,
    });
  }
  for (const f of out) {
    if (f.kind !== 'choice') continue;
    // A lone checkbox is its own question, such as "I agree to the privacy notice".
    f.label ||= f.multiple && f.options.length === 1 ? f.options[0].label : f.question || f.options[0]?.label || '';
  }
  return out;
}

const DETAILS = [
  [/^(legal |given )?first name$/i, 'firstName'], [/^(legal |family )?(last name|surname)$/i, 'lastName'],
  [/^(your )?(full |legal |full legal )?name$/i, 'fullName'], [/^(your )?e-?mail( address)?$/i, 'email'],
  [/^(your )?(mobile |cell )?(phone|telephone)( number)?$/i, 'phone'],
  [/^(your )?linked ?in( profile| url| profile url| link)?$/i, 'linkedin'], [/^(your )?github( profile| url| profile url| link)?$/i, 'github'],
  [/^(your )?(personal )?(website|portfolio)( url| link)?( ?(\/|or) ?(website|portfolio))?( url)?$/i, 'website'],
  [/^(your )?(current )?(location|city)( \(city\))?$|^where are you (currently )?(based|located)\??$/i, 'location'],
  [/^(your )?current( ?(\/|or) ?most recent)? (company|employer)( name)?$/i, 'company'], [/^(your )?current( ?(\/|or) ?most recent)? (job )?(title|role)$/i, 'title'],
  [/^country( of residence)?$/i, 'country'],
];
const NAMES = {
  first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone', name: 'fullName', location: 'location', org: 'company',
  _systemfield_name: 'fullName', _systemfield_email: 'email', _systemfield_phone: 'phone', _systemfield_location: 'location',
  'urls[linkedin]': 'linkedin', 'urls[github]': 'github', 'urls[portfolio]': 'website',
};

/** Finds the person's answer to a question. Returns { value } or { problem }, or {} if there is none. */
export function answerFor(field, me, settings, { role = '', salary = null } = {}) {
  const label = tidy(field.label);
  if (settings.holdIfAsked.some(q => has(label, q))) return { hold: true, problem: 'you asked to answer this yourself' };
  const matches = settings.answers.filter(a => has(label, a.asks) && (!a.titles.length || a.titles.some(t => has(role, t))));
  if (matches.length) {
    const values = [...new Set(matches.map(m => same(m.answer)))];
    // "Can you work here without sponsorship?" can match two answers that point opposite ways.
    if (values.length > 1) return { problem: 'your saved answers disagree' };
    const asked = countriesIn(label), mine = settings.location.countries.map(countryKey);
    if (mine.length && asked.size && ![...asked].some(c => mine.includes(c))) return { problem: 'it asks about another country' };
    const a = matches[0], ask = Number(a.answer.replace(/[$,\s]/g, ''));
    if (matches.some(m => m.cap) && salary && salary.currency === settings.salary.currency && ask > salary.max) return { value: String(salary.max) };
    return { value: a.answer };
  }
  if (field.kind === 'choice' || field.kind === 'select') return {};
  const key = NAMES[String(field.name).toLowerCase()] || NAMES[String(field.id).toLowerCase()] || DETAILS.find(([re]) => re.test(label))?.[1];
  return key && me[key] ? { value: me[key], detail: key } : {};
}

/** Picks the option that says the same as the answer. Null unless exactly one does. */
export function pickOption(options, answer) {
  const a = same(answer);
  const exact = options.filter(o => same(o.label) === a);
  if (exact.length === 1) return exact[0];
  const starts = options.filter(o => same(o.label).startsWith(a) && !/[\p{L}\p{N}]/u.test(same(o.label)[a.length] || ''));
  return !exact.length && starts.length === 1 ? starts[0] : null;
}

const at = key => `[data-jc="${key}"]`;

async function fillCombo(page, field, answer) {
  const box = page.locator(at(field.key));
  const city = answer.detail === 'location' ? answer.value.split(',')[0].trim() : null;
  await box.click();
  await box.fill(city || answer.value);
  const list = page.locator('[role="option"]:visible');
  await list.first().waitFor({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(400); // lists fetched from a server settle after the first entry
  const labels = await list.allInnerTexts();
  let i;
  if (city) {
    const parts = answer.value.split(',').slice(1).map(p => same(stateName(p.trim()))).filter(Boolean);
    const near = labels.map((l, n) => [same(l), n]).filter(([l]) => l.startsWith(same(city)));
    const exact = near.filter(([l]) => parts.every(p => l.includes(p)));
    i = (exact[0] || (near.length === 1 ? near[0] : []))[1];
  } else i = labels.indexOf(pickOption(labels.map(label => ({ label })), answer.value)?.label);
  if (i == null || i < 0) { await page.keyboard.press('Escape'); await box.fill('').catch(() => {}); return false; }
  await list.nth(i).click();
  return true;
}

async function fillField(page, field, answer) {
  const el = page.locator(at(field.key));
  if (field.kind === 'text') {
    await el.fill(answer.value);
    return (await el.inputValue()) !== '';
  }
  if (field.kind === 'combo') return fillCombo(page, field, answer);
  const option = pickOption(field.options, answer.value);
  if (!option) return false;
  if (field.kind === 'select') { await el.selectOption(option.value); return true; }
  const target = page.locator(at(option.key));
  if (await target.evaluate(x => x.tagName === 'BUTTON')) await target.click();
  else await target.check({ force: true });
  return true;
}

/** A page that is still loading can wipe what was typed, so a filled box has to be looked at again. */
const cleared = f => (f.kind === 'text' || f.kind === 'select') && !f.filled;

/** Fills the form. Returns the reasons a person is needed, which is empty when it is ready to send. */
export async function fillForm(page, { me, settings, job, resume, letterPdf, letterText }) {
  const done = new Set(), traps = new Set(), problems = new Map();
  let resumeIn = false, letterIn = false;
  // Answers can reveal more questions, so read the form again until nothing new appears.
  for (let round = 0; round < 4; round++) {
    let acted = false;
    for (const f of await page.evaluate(readFields)) {
      if (done.has(f.key) && !cleared(f)) continue;
      if (/leave (this )?(field )?(blank|empty)/i.test(f.label)) { done.add(f.key); traps.add(f.key); continue; } // a trap for bots, as the label says
      const about = `${f.label} ${f.name} ${f.id}`;
      const isLetter = /cover[\s_-]?letter/i.test(about);
      let ok = false;
      try {
        if (f.kind === 'file') {
          const file = isLetter ? letterPdf : !resumeIn && /resume|r[ée]sum[ée]|\bcv\b/i.test(about.replace(/_/g, ' ')) && !/autofill|parse/i.test(f.label) ? resume : null;
          if (!file) continue;
          await page.locator(at(f.key)).setInputFiles(file);
          ok = true;
          if (isLetter) letterIn = true; else resumeIn = true;
          await page.waitForTimeout(1500);
        } else if (isLetter && f.kind === 'text') {
          if (!letterText || letterIn) continue;
          await page.locator(at(f.key)).fill(letterText);
          ok = letterIn = true;
        } else {
          const answer = answerFor(f, me, settings, job);
          if (answer.problem) { if (f.required || answer.hold) problems.set(f.key, `"${tidy(f.label).slice(0, 90)}" (${answer.problem})`); continue; }
          if (answer.value == null) continue;
          ok = await fillField(page, f, answer);
        }
      } catch (e) { ok = false; }
      if (ok) { done.add(f.key); acted = true; }
    }
    if (!acted) break;
    await page.waitForTimeout(500);
  }
  const reasons = [];
  if (!resumeIn) reasons.push('no place found to attach the resume');
  const open = (await page.evaluate(readFields)).filter(f => !traps.has(f.key) && (!done.has(f.key) || cleared(f)) && (problems.has(f.key) || (f.required && !f.filled)));
  if (open.length) reasons.push(`needs your answer: ${open.map(f => problems.get(f.key) || `"${tidy(f.label || f.name).slice(0, 90)}"`).join(', ')}`);
  return { reasons, letterIn };
}

/** Why a person has to take over this page, or null. */
export async function blocker(page) {
  return page.evaluate(() => {
    const on = el => { const r = el.getBoundingClientRect(); return el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && r.width > 150 && r.height > 50 && r.bottom > 0 && r.right > 0; };
    const frames = document.querySelectorAll('iframe[src*="hcaptcha.com"], iframe[src*="/recaptcha/"], iframe[src*="challenges.cloudflare.com"], iframe[src*="arkoselabs.com"]');
    if ([...frames].some(f => !f.closest('.grecaptcha-badge') && on(f))) return 'the site shows a CAPTCHA';
    if ([...document.querySelectorAll('input[type="password"]')].some(e => e.checkVisibility())) return 'the site needs an account';
    if (/(security|verification|confirmation) code|verify your email/i.test(document.body.innerText) && document.querySelector('input[autocomplete="one-time-code"], input[id*="security"], input[name*="code"], input[maxlength="1"]')) return 'the site emailed you a code';
    return null;
  });
}

export const isConfirmed = text => /thank(s| you)[^.!]{0,20} for (applying|your application|submitting)|application (has been |was |is )?(successfully )?(submitted|received|sent)|(we('ve| have)|successfully) (received|submitted) your application/i.test(text);
export const isClosed = text => /(job|position|posting|role)[^.]{0,40}(no longer (available|open|accepting|active)|(has been|was|is) (closed|filled|removed))|(couldn't|could not) find (anything here|that job)|page not found|job not found/i.test(text);

export async function submitButton(page) {
  const buttons = page.locator('button:visible, input[type="submit"]:visible');
  const names = await buttons.evaluateAll(all => all.map(b => (b.innerText || b.value || '').trim()));
  const i = names.findIndex(n => /^(submit|send)( (my |your )?application)?$/i.test(n));
  return i < 0 ? null : buttons.nth(i);
}
