/**
 * Shared vocabulary: countries, jurisdictions, data categories and name matching.
 * Pure functions, used by the browser UI, the Forge backend and the tests.
 */

const EU = [
  'Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland',
  'France', 'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg',
  'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden',
];

/** Jurisdictions that contain countries. "Worldwide" contains everything we know about. */
export const REGIONS = {
  'European Union': EU,
  'European Economic Area': [...EU, 'Iceland', 'Liechtenstein', 'Norway'],
  Worldwide: null,
};

/** Canonical country name -> spellings that may appear in a document. */
export const COUNTRIES = {
  ...Object.fromEntries(EU.map((c) => [c, [c]])),
  Czechia: ['Czechia', 'Czech Republic'],
  Netherlands: ['Netherlands', 'the Netherlands'],
  Iceland: ['Iceland'],
  Liechtenstein: ['Liechtenstein'],
  Norway: ['Norway'],
  Switzerland: ['Switzerland'],
  'United Kingdom': ['United Kingdom', 'UK', 'U.K.', 'Great Britain'],
  'United States': ['United States', 'United States of America', 'USA', 'U.S.A.', 'US', 'U.S.'],
  Canada: ['Canada'],
  Mexico: ['Mexico'],
  Brazil: ['Brazil'],
  Morocco: ['Morocco'],
  Tunisia: ['Tunisia'],
  Egypt: ['Egypt'],
  'South Africa': ['South Africa'],
  'United Arab Emirates': ['United Arab Emirates', 'UAE'],
  'Saudi Arabia': ['Saudi Arabia'],
  Turkey: ['Turkey', 'Türkiye'],
  Israel: ['Israel'],
  India: ['India'],
  Singapore: ['Singapore'],
  Japan: ['Japan'],
  'South Korea': ['South Korea', 'Republic of Korea'],
  China: ['China'],
  'Hong Kong': ['Hong Kong'],
  Australia: ['Australia'],
  'New Zealand': ['New Zealand'],
};

export const REGION_SPELLINGS = {
  'European Union': ['European Union', 'EU', 'E.U.', 'EU member states'],
  'European Economic Area': ['European Economic Area', 'EEA'],
  Worldwide: ['Worldwide', 'Global', 'Globally', 'All countries', 'All regions', 'All jurisdictions'],
};

/**
 * Data categories. `sensitive` categories are never implied by broad wording such as
 * "personal data": a document must name them (or a listed synonym) explicitly.
 */
export const DATA_TYPES = {
  'Contact details': { sensitive: false, words: ['contact details', 'contact data', 'contact information', 'business contact'] },
  'Employee records': { sensitive: false, words: ['employee records', 'employee data', 'personnel records', 'hr records', 'employment records'] },
  'Usage data': { sensitive: false, words: ['usage data', 'usage statistics', 'telemetry', 'log data'] },
  'Bank details': { sensitive: true, words: ['bank details', 'bank account', 'bank data', 'banking details', 'account numbers', 'iban'] },
  'Payment card data': { sensitive: true, words: ['payment card', 'card data', 'cardholder data', 'credit card'] },
  'Health data': { sensitive: true, words: ['health data', 'medical data', 'medical records', 'patient data', 'health information'] },
  'Government IDs': { sensitive: true, words: ['government id', 'national id', 'passport', 'social security', 'tax identification', 'identity documents'] },
  'Biometric data': { sensitive: true, words: ['biometric'] },
};

/** Broad wording. Covers ordinary categories only, never sensitive ones. */
export const GENERIC_DATA = 'Personal data (general)';
const GENERIC_WORDS = ['personal data', 'personal information', 'personally identifiable information', 'pii'];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function hasWord(text, word) {
  // Two- and three-letter codes must be upper case, so the pronoun "us" is never read as a country.
  const isCode = /^[A-Z.]{2,6}$/.test(word);
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc(word)}(?![\\p{L}\\p{N}])`, isCode ? 'u' : 'iu').test(text);
}

/** Finds the countries and jurisdictions named in a piece of text. */
export function findPlaces(text) {
  const out = [];
  for (const [name, words] of Object.entries(REGION_SPELLINGS)) if (words.some((w) => hasWord(text, w))) out.push(name);
  for (const [name, words] of Object.entries(COUNTRIES)) if (words.some((w) => hasWord(text, w))) out.push(name);
  return out;
}

/** Finds the data categories named in a piece of text. */
export function findDataTypes(text) {
  const t = text.toLowerCase();
  const out = Object.entries(DATA_TYPES).filter(([, d]) => d.words.some((w) => t.includes(w))).map(([n]) => n);
  if (GENERIC_WORDS.some((w) => hasWord(text, w === 'pii' ? 'PII' : w))) out.push(GENERIC_DATA);
  return out;
}

/** Does a stated place include the needed country? Returns how, or null. */
export function placeCovers(stated, needed) {
  if (stated === needed) return 'exact';
  if (stated === 'Worldwide') return 'region';
  const members = REGIONS[stated];
  return members && members.includes(needed) ? 'region' : null;
}

/** Does a stated data category include the needed one? Returns how, 'too-broad', or null. */
export function dataCovers(stated, needed) {
  if (stated === needed) return 'exact';
  if (stated !== GENERIC_DATA) return null;
  return DATA_TYPES[needed] && !DATA_TYPES[needed].sensitive ? 'general' : 'too-broad';
}

export const isSensitive = (name) => !!(DATA_TYPES[name] && DATA_TYPES[name].sensitive);

const LEGAL_FORMS = [
  'incorporated', 'inc', 'corporation', 'corp', 'llc', 'llp', 'lp', 'limited', 'ltd', 'plc', 'gmbh', 'ag', 'se', 'kg',
  'sarl', 'sas', 'sa', 'spa', 'srl', 'bv', 'nv', 'oy', 'ab', 'as', 'aps', 'pty', 'pte', 'co', 'company',
];
const FORM_ALIAS = { incorporated: 'inc', corporation: 'corp', limited: 'ltd', company: 'co' };

const words = (s) =>
  String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/(?<=\b\p{L})\.(?=\p{L}\b)/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** Splits "Acme Systems GmbH" into its trading name and its legal form. */
export function splitEntity(name) {
  const w = words(name);
  const forms = [];
  while (w.length > 1 && LEGAL_FORMS.includes(w[w.length - 1])) forms.unshift(w.pop());
  return { base: w.join(' '), form: forms.map((f) => FORM_ALIAS[f] || f).join(' ') };
}

/**
 * Compares two legal entity names.
 * 'same' | 'different-form' (same trading name, other company) | 'ambiguous' (legal form missing) | 'different'
 */
export function compareEntities(a, b) {
  const x = splitEntity(a);
  const y = splitEntity(b);
  if (!x.base || !y.base || x.base !== y.base) return 'different';
  if (x.form === y.form) return 'same';
  return x.form && y.form ? 'different-form' : 'ambiguous';
}

const GENERIC_SERVICE = new Set(['the', 'service', 'services', 'platform', 'application', 'app', 'module', 'product', 'system', 'component', 'suite', 'software', 'solution', 'tool', 'feature', 'features']);

const ALL_SERVICES = /^(all|any)( of)?( the| its)?( supplier s)?( products| services| products and services| services and products)$/;

/** Compares a service named in a document with the service being approved. */
export function compareServices(stated, needed) {
  const s = words(stated).join(' ');
  const n = words(needed).join(' ');
  if (!s || !n) return 'different';
  if (s === n) return 'same';
  if (ALL_SERVICES.test(s)) return 'all';
  // A partial name ("payroll module" / "Acme Payroll") is a hint, never proof either way.
  const S = words(stated).filter((w) => !GENERIC_SERVICE.has(w));
  const N = words(needed).filter((w) => !GENERIC_SERVICE.has(w));
  if (!S.length || !N.length) return 'different';
  if (S.join(' ') === N.join(' ')) return 'same';
  const subset = (a, b) => a.every((w) => b.includes(w));
  const telling = N.length > 1 ? N.slice(1) : N; // words beyond the brand name
  return subset(S, N) || subset(N, S) || telling.some((w) => S.includes(w)) ? 'ambiguous' : 'different';
}

/** "United States" reads as "the United States" inside a sentence. */
export const sayPlace = (c) => (/^(United |Netherlands$|Philippines$|Bahamas$|Czech Republic$|Dominican Republic$|European )/.test(c) ? `the ${c}` : c);
