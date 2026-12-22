/* Reads pay out of job descriptions. Pay is always returned per year. */

const HOURS = 2080;
const PER = { hour: HOURS, day: 260, week: 52, month: 12, year: 1 };

export function periodOf(text) {
  const t = String(text || '').toLowerCase();
  if (/hour|\bhr\b|hourly/.test(t)) return 'hour';
  if (/\bday\b|daily/.test(t)) return 'day';
  if (/week/.test(t)) return 'week';
  if (/month/.test(t)) return 'month';
  if (/year|annual|annum|\byr\b/.test(t)) return 'year';
  return null;
}

export function yearly(min, max, period, currency) {
  const lo = Number(min) || 0, hi = Number(max) || 0;
  if (!lo && !hi) return null;
  const k = PER[period] || 1;
  return { min: Math.round((lo || hi) * k), max: Math.round((hi || lo) * k), currency: (currency || 'USD').toUpperCase() };
}

const CUR = '(?:(US|USD|CA|CAD|C|AU|AUD|A|NZ|SG)\\s?)?([$£€])';
const AMOUNT = '(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s?([kK])?(?![\\d%]|\\s?(?:[mMbB]\\b|million|billion|\\+?\\s?(?:customers|employees)))';
const UNIT = '(?:\\s*(?:USD|CAD|EUR|GBP|AUD))?';
const RANGE = new RegExp(`${CUR}\\s?${AMOUNT}${UNIT}(?:\\s*(?:/|per|an?)\\s*(?:year|yr|hour|hr))?\\s*(?:-|–|—|to|and)\\s*(?:(?:US|USD|CA|CAD|C|AU|AUD|A)?\\s?[$£€])?\\s?${AMOUNT}`, 'g');
const SINGLE = new RegExp(`${CUR}\\s?${AMOUNT}`, 'g');

const num = (n, k) => Number(n.replace(/,/g, '')) * (k ? 1000 : 1);

function currencyOf(prefix, symbol, after) {
  if (symbol === '£') return 'GBP';
  if (symbol === '€') return 'EUR';
  const named = /^\s*(USD|CAD|AUD)\b/.exec(after)?.[1];
  if (named) return named;
  if (/^C/.test(prefix || '')) return 'CAD';
  if (/^A/.test(prefix || '')) return 'AUD';
  if (prefix === 'NZ') return 'NZD';
  if (prefix === 'SG') return 'SGD';
  return 'USD';
}

function toYearly(lo, hi, before, after) {
  // The unit sits right beside the figure. Words further away often describe something else.
  let period = periodOf(after.slice(0, 28)) || periodOf(before.slice(-28));
  if (hi >= 15000) period = period === 'month' ? 'month' : 'year';
  else if (period === 'hour' && hi <= 500) { /* hourly */ }
  else if (period === 'month' && hi >= 1000) { /* monthly */ }
  else return null;
  const k = PER[period];
  return hi * k > 2000000 ? null : [lo * k, hi * k];
}

/** Widest pay range stated in the text, or null if none is stated clearly. */
export function salaryFromText(text) {
  const t = String(text || '');
  const found = [];
  const add = (m, lo, hi, prefix, symbol) => {
    const before = t.slice(Math.max(0, m.index - 60), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (/(rais|fund|revenue|valuation|budget|bonus|stipend|equity|reimburse|sign-?on|deals?|quota|portfolio|grant)\w*[^.]{0,25}$/i.test(before)) return;
    if (/^\s*(?:\w+\s){0,2}(stipend|bonus|budget|reimburse|in funding|grant|quota)/i.test(after)) return;
    const y = toYearly(lo, hi, before, after);
    if (y) found.push({ min: y[0], max: y[1], currency: currencyOf(prefix, symbol, after) });
  };
  for (const m of t.matchAll(RANGE)) {
    const hi = num(m[5], m[6]);
    let lo = num(m[3], m[4]);
    if (m[6] && !m[4] && lo < 1000) lo *= 1000; // "$120-150K"
    if (hi >= lo) add(m, lo, hi, m[1], m[2]);
  }
  if (!found.length) {
    for (const m of t.matchAll(SINGLE)) {
      const near = t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 25);
      if (/salary|compensation|\bpay\b|base|per (year|hour|annum)|annual|hourly|\/\s?(yr|hr|year|hour)/i.test(near)) {
        const v = num(m[3], m[4]);
        add(m, v, v, m[1], m[2]);
      }
    }
  }
  if (!found.length) return null;
  const currency = found.some(f => f.currency === 'USD') ? 'USD' : found[0].currency;
  const same = found.filter(f => f.currency === currency);
  return { min: Math.round(Math.min(...same.map(f => f.min))), max: Math.round(Math.max(...same.map(f => f.max))), currency };
}

export function describePay(s) {
  if (!s) return 'not listed';
  const f = n => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  return `${s.min === s.max ? f(s.max) : `${f(s.min)}-${f(s.max)}`} ${s.currency}`;
}
