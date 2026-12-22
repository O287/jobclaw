/* Just enough geography to tell whether a job's location is somewhere the person can work. */

const US_STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska',
  NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const US_CITIES = ['San Francisco', 'Bay Area', 'Los Angeles', 'Seattle', 'Austin', 'Boston', 'Chicago', 'Denver',
  'Atlanta', 'Miami', 'Dallas', 'Houston', 'Philadelphia', 'Phoenix', 'San Diego', 'Portland', 'NYC', 'Brooklyn',
  'Palo Alto', 'Mountain View', 'San Jose', 'Salt Lake City', 'Nashville', 'Minneapolis', 'Detroit', 'Charlotte'];

const ALIASES = {
  'united states': ['United States', 'United States of America', 'USA', 'U.S.', 'U.S.A.', 'US', 'Stateside', ...Object.values(US_STATES), ...US_CITIES],
  'united kingdom': ['United Kingdom', 'UK', 'U.K.', 'England', 'Scotland', 'Wales', 'Northern Ireland', 'Great Britain', 'London', 'Manchester', 'Edinburgh'],
  canada: ['Canada', 'Ontario', 'British Columbia', 'Quebec', 'Alberta', 'Toronto', 'Vancouver', 'Montreal', 'Ottawa', 'Calgary'],
  germany: ['Germany', 'Berlin', 'Munich', 'Hamburg'], france: ['France', 'Paris'], spain: ['Spain', 'Madrid', 'Barcelona'],
  portugal: ['Portugal', 'Lisbon', 'Porto'], ireland: ['Ireland', 'Dublin'], netherlands: ['Netherlands', 'Amsterdam'],
  poland: ['Poland', 'Warsaw', 'Krakow'], italy: ['Italy', 'Milan', 'Rome'], sweden: ['Sweden', 'Stockholm'],
  switzerland: ['Switzerland', 'Zurich'], india: ['India', 'Bangalore', 'Bengaluru', 'Hyderabad', 'Mumbai', 'Pune', 'Delhi', 'Gurgaon', 'Chennai'],
  australia: ['Australia', 'Sydney', 'Melbourne', 'Brisbane'], brazil: ['Brazil', 'Brasil', 'São Paulo', 'Sao Paulo'],
  mexico: ['Mexico', 'Mexico City'], japan: ['Japan', 'Tokyo'], singapore: ['Singapore'], israel: ['Israel', 'Tel Aviv'],
  'south korea': ['South Korea', 'Korea', 'Seoul'], china: ['China', 'Beijing', 'Shanghai', 'Shenzhen', 'Hong Kong'],
  'united arab emirates': ['United Arab Emirates', 'UAE', 'Dubai', 'Abu Dhabi'],
};
for (const c of ['Argentina', 'Austria', 'Belgium', 'Bulgaria', 'Chile', 'Colombia', 'Costa Rica', 'Croatia', 'Cyprus',
  'Czech Republic', 'Czechia', 'Denmark', 'Egypt', 'Estonia', 'Finland', 'Greece', 'Hungary', 'Indonesia', 'Kenya',
  'Latvia', 'Lithuania', 'Luxembourg', 'Malaysia', 'New Zealand', 'Nigeria', 'Norway', 'Pakistan', 'Peru', 'Philippines',
  'Romania', 'Saudi Arabia', 'Serbia', 'Slovakia', 'Slovenia', 'South Africa', 'Taiwan', 'Thailand', 'Turkey', 'Ukraine',
  'Uruguay', 'Vietnam', 'Sri Lanka', 'Bangladesh', 'Nepal', 'Ghana', 'Morocco', 'Venezuela', 'Ecuador', 'Bolivia', 'Paraguay',
  'Guatemala', 'Panama', 'Dominican Republic', 'Jamaica', 'Iceland', 'Malta', 'Albania', 'Armenia', 'Kazakhstan', 'Jordan', 'Qatar', 'Tunisia']) ALIASES[c.toLowerCase()] = [c];

const REGIONS = {
  'north america': ['united states', 'canada', 'mexico'],
  americas: ['united states', 'canada', 'mexico', 'brazil', 'argentina', 'chile', 'colombia', 'costa rica', 'peru', 'uruguay'],
  latam: ['mexico', 'brazil', 'argentina', 'chile', 'colombia', 'costa rica', 'peru', 'uruguay'],
  'latin america': ['mexico', 'brazil', 'argentina', 'chile', 'colombia', 'costa rica', 'peru', 'uruguay'],
  'south america': ['brazil', 'argentina', 'chile', 'colombia', 'peru', 'uruguay'],
  europe: null, emea: null, eu: null, apac: null, asia: null, africa: null, 'middle east': null,
};
const EUROPE = ['united kingdom', 'germany', 'france', 'spain', 'portugal', 'ireland', 'netherlands', 'poland', 'italy',
  'sweden', 'switzerland', 'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech republic', 'czechia', 'denmark',
  'estonia', 'finland', 'greece', 'hungary', 'latvia', 'lithuania', 'luxembourg', 'norway', 'romania', 'serbia', 'slovakia', 'slovenia', 'ukraine'];
const ASIA = ['india', 'japan', 'singapore', 'south korea', 'china', 'indonesia', 'malaysia', 'philippines', 'taiwan', 'thailand', 'vietnam', 'pakistan'];
const MIDDLE_EAST = ['israel', 'united arab emirates', 'egypt', 'saudi arabia', 'turkey'];
const AFRICA = ['south africa', 'egypt', 'kenya', 'nigeria'];
Object.assign(REGIONS, {
  europe: EUROPE, eu: EUROPE.filter(c => !['united kingdom', 'switzerland', 'norway', 'serbia', 'ukraine'].includes(c)),
  asia: ASIA, apac: [...ASIA, 'australia', 'new zealand'], africa: AFRICA, 'middle east': MIDDLE_EAST,
  emea: [...EUROPE, ...MIDDLE_EAST, ...AFRICA],
});

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (s, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])${esc(s)}(?![\\p{L}\\p{N}])`, flags);

/** Every country a location string could refer to. Empty when it names none we know. */
export function countriesIn(text) {
  // The US Virgin Islands and similar appear in long lists of non-US places.
  let rest = String(text || '').replace(/(Virgin Islands|Minor Outlying Islands),? \(?U\.?S\.?\)?|U\.?S\.? Virgin Islands|United States Minor Outlying Islands|South Georgia/gi, ' Overseas ');
  const found = new Set();
  // Longest names first and removed once seen, so "New Mexico" is not also Mexico.
  const names = Object.entries(ALIASES).flatMap(([c, all]) => all.map(n => [n, [c]]))
    .concat(Object.entries(REGIONS))
    .sort((a, b) => b[0].length - a[0].length);
  for (const [name, countries] of names) {
    // "US" and "UK" are matched in capitals only, so the word "us" is not a country.
    const re = word(name, name.length <= 3 ? 'gu' : 'giu');
    const upper = name.length <= 3 && name === name.toLowerCase() ? word(name.toUpperCase(), 'gu') : re;
    if (upper.test(rest)) {
      countries.forEach(c => found.add(c));
      upper.lastIndex = 0;
      rest = rest.replace(upper, ' ');
    }
  }
  if (new RegExp(`,\\s*(${Object.keys(US_STATES).join('|')})(?![\\p{L}\\p{N}])`, 'u').test(rest)) found.add('united states');
  return found;
}

export const countryKey = name => {
  const k = String(name).trim().toLowerCase();
  return Object.keys(ALIASES).find(c => c === k || ALIASES[c].some(a => a.toLowerCase() === k)) || k;
};
export const hasWord = (text, phrase) => word(phrase).test(text);
export const isWorldwide = t => /\b(anywhere|worldwide|global(ly)?|international)\b/i.test(t);
/** "GA" becomes "Georgia". Anything else is returned as it is. */
export const stateName = s => US_STATES[s.toUpperCase()] || s;
