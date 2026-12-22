/**
 * Finds candidate facts in the text of a supplier document.
 *
 * Input is plain text, page by page. Output is a list of DRAFT facts, each with the exact passage
 * it came from and its page number. Nothing here is treated as true until a person confirms it.
 * Every quote is checked against the page text before it is returned; a quote that cannot be found
 * word for word is dropped.
 */
import { COUNTRIES, DATA_TYPES, GENERIC_DATA, REGION_SPELLINGS as REGION_WORDS, compareEntities, compareServices, findDataTypes, findPlaces, splitEntity, dataCovers, placeCovers } from './vocab.js';

export const FIELDS = {
  entity: 'Legal entity', service: 'Service covered', service_excluded: 'Service excluded',
  country: 'Country covered', country_excluded: 'Country excluded', data: 'Data covered', data_excluded: 'Data excluded',
  period_end: 'Audit period ends', tested_on: 'Testing finished', valid_from: 'Valid from', valid_until: 'Valid until',
};

export const tidy = (s) => String(s || '').replace(/[\u0001\u00ad\u200b]/g, '').replace(/\s+/g, ' ').trim();

/** True only if the quote appears word for word on that page. */
export function quoteIsOnPage(pages, page, quote) {
  const p = pages.find((x) => x.page === Number(page));
  const q = tidy(quote);
  return !!p && q.length >= 3 && tidy(p.text).includes(q);
}

/** A PDF with almost no text is probably a scan. */
export function isReadable(pages) {
  const letters = pages.reduce((n, p) => n + (p.text.match(/\p{L}/gu) || []).length, 0);
  return pages.length > 0 && letters >= 80 && letters / pages.length >= 25;
}

/* ---------------------------------------------------------------- passages */

const LABEL = /^(?:[•●▪*–-]\s*)?(?:\d+(?:\.\d+)*\.?\s+)?([A-Z][A-Za-z][A-Za-z /()&'-]{1,48}?)\s*:\s*(.*)$/;
const ABBREV = /(?:\b(?:Inc|Ltd|Corp|Co|No|Nos|Mr|Ms|Dr|St|vs|etc|approx|incl|e\.g|i\.e|U\.S|U\.K|S\.A|B\.V|N\.V)|\b[A-Z])\.$/;

function sentences(text) {
  const parts = text.split(/(?<=[.;!?])\s+(?=[A-Z0-9"“(])/);
  const res = [];
  for (const part of parts) {
    if (res.length && ABBREV.test(res[res.length - 1])) res[res.length - 1] += ` ${part}`;
    else res.push(part);
  }
  return res.map(tidy).filter(Boolean);
}

/** A table row such as "Issued to<TAB>Acme GmbH" reads as label and value. */
function tableRow(raw) {
  const cells = raw.split('\t').map(tidy).filter(Boolean);
  if (cells.length !== 2 || cells[0].length > 50 || !/^[A-Z]/.test(cells[0]) || /[.;,]$/.test(cells[0])) return null;
  return { label: cells[0].replace(/\s*:$/, ''), body: cells[1] };
}

/** Splits each page into passages: "Label: value" rows, table rows, bullets and sentences. */
export function passages(pages) {
  const list = [];
  const marked = pages.some((p) => p.text.includes('\u0001'));
  for (const { page, text } of pages) {
    const blocks = [];
    for (const raw of text.split('\n')) {
      const line = tidy(raw);
      if (!line) { blocks.push(null); continue; }
      if (raw.startsWith('\u0001') && !LABEL.test(line)) { blocks.push({ t: line, head: true }); continue; }
      const row = raw.includes('\t') ? tableRow(raw) : null;
      if (row) { blocks.push({ t: line, ...row }); continue; }
      const prev = blocks[blocks.length - 1];
      const starts = LABEL.test(line) || /^[•●▪*]\s|^\d+(\.\d+)*\.?\s+[A-Z]/.test(line);
      const heading = prev && (prev.head || (!prev.label && prev.t.length < 60 && !/[.,:;]$/.test(prev.t) && /^[A-Z]/.test(line) && !LABEL.test(prev.t)));
      if (prev && !starts && !heading) { prev.t += ` ${line}`; if (prev.label) prev.body += ` ${line}`; } else blocks.push({ t: line });
    }
    let section = '';
    for (const b of blocks.filter(Boolean)) {
      const m = b.label ? [null, b.label, b.body] : b.t.match(LABEL);
      if (m && !m[2]) { section = m[1]; continue; }
      if (m) { list.push({ page, quote: b.t, label: m[1].toLowerCase(), body: m[2], section: section.toLowerCase() }); continue; }
      const isHeading = marked ? !!b.head : b.t.length < 60 && !/[.;,]$/.test(b.t) && !/\d{4}/.test(b.t);
      if (isHeading && !/^[•●▪*]/.test(b.t)) { section = b.t; list.push({ page, quote: b.t, label: '', body: b.t, section: '', heading: true }); continue; }
      for (const s of sentences(b.t)) list.push({ page, quote: s, label: '', body: s.replace(/^[•●▪*]\s*/, ''), section: section.toLowerCase() });
    }
  }
  return list;
}

/* ------------------------------------------------------------------- dates */

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE_SRC = `(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{4}|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})`;

const iso = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

/** Reads one written date. `options` is set when day and month cannot be told apart. */
export function parseDate(s) {
  const t = tidy(s);
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { value: iso(+m[1], +m[2], +m[3]) };
  m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (m) {
    const a = iso(+m[3], +m[2], +m[1]);
    const b = iso(+m[3], +m[1], +m[2]);
    if (a && b && a !== b) return { value: null, options: [a, b] };
    return { value: a || b };
  }
  const mon = t.match(/[A-Za-z]{3,}/g)?.map((w) => MON.indexOf(w.slice(0, 3).toLowerCase())).find((i) => i >= 0);
  const nums = t.match(/\d+/g)?.map(Number) || [];
  const year = nums.find((n) => n > 31);
  const day = nums.find((n) => n <= 31);
  return { value: mon == null || !year || !day ? null : iso(year, mon + 1, day) };
}

const datesIn = (s) => (s.match(new RegExp(DATE_SRC, 'g')) || []).map(parseDate).filter((d) => d.value || d.options);

/* -------------------------------------------------------------- exclusions */

const EXC_LABEL = /\b(exclusions?|excluded|exclud|out[- ]of[- ]scope|not in scope|not covered|not tested|not included|limitations?|carve[- ]?outs?)\b/i;
const EXC_AFTER = /\b(?:except(?:ing)?(?: for)?|excluding|with the (?:exception|exclusion) of|other than|apart from|aside from|save for|leaving out|omitting|without (?:testing|assessing|examining|auditing|covering|including)|but not|not including|(?:do|does|did|shall|will|may|must)(?: not|n't)(?: \w+)? (?:cover|include|extend to|apply to|consider|address|assess|test|examine|evaluate|review|audit|involve|support|offer|submit|upload|send|share|enter|provide|disclose|permit|allow|authori[sz]e|process|store|hold|collect|handle|retain|keep|access|transfer)|(?:excludes?|omits?))\b/i;
// "Shall not process personal data other than on instructions" limits how data is used. It excludes nothing.
const HANDLING = /(?: not|n't)(?: \w+)? (?:process|store|hold|collect|handle|retain|keep|access|transfer)$/i;
const CONDITION = /\b(?:other than|except|unless|without|outside|longer than|beyond|until|for any (?:other )?purpose|to any (?:third|other)|only (?:if|when|on|as|for))\b/i;
const EXC_BEFORE = /\b(?:is|are|was|were|remains?|has been|have been)(?: explicitly| expressly| specifically| entirely)? (?:excluded|out[- ]of[- ]scope|outside(?: the)? scope|not (?:in scope|covered|included|tested|part of|assessed|permitted|authori[sz]ed))\b/i;
// "Could not be assessed", "has not yet been tested", "no testing was carried out on", "neither ... nor".
const CHECKED = '(?:tested|assessed|covered|included|examined|audited|reviewed|evaluated|verified|certified)';
const NOT_DONE = new RegExp(`(?:\\bnot|n't|\\bcannot)(?: yet| currently)?(?: be| been)?(?: yet| fully| explicitly)? (?:${CHECKED}|within|subject to|available|offered|operated|hosted|located|deployed|supported)\\b|\\bno (?:\\w+ ){0,2}(?:testing|tests?|assessments?|audits?|examinations?|reviews?|evaluations?|coverage|certification) (?:of|on|for|was|were|is|are|has|have|took|exists?)\\b|\\b(?:must|may|shall|should) not be \\w+ed\\b|\\bneither\\b(?=.*\\b${CHECKED}\\b)|\\bexcluded from\\b|\\bout[- ]of[- ]scope\\b|\\boutside(?: of)?(?: the| this| our| its)?(?: \\w+)? scope\\b|\\b(?:unable|not able) to (?:test|assess|examine|audit|review|evaluate|verify|cover|include)\\b`, 'i');
// A plan is not evidence. It covers nothing, and it excludes nothing either.
const PLANNED = /\b(?:is|are|was|were|been|be|remains?) (?:\w+ )?(?:planned|scheduled|postponed|deferred|delayed|pending|foreseen|envisaged|intended|expected)\b|\b(?:will|shall|to|yet to) be (?:tested|assessed|examined|audited|reviewed|evaluated|certified)\b|\b(?:will|shall|may|might|could|can|to) be (?:added|onboarded|enabled|extended)\b|\bwould (?:be|have)\b|\bplans? to\b|\bunder (?:evaluation|review|consideration|development|construction)\b|\bin (?:preparation|planning|development)\b/i;
const PLANNED_LABEL = /\b(?:planned|future|upcoming|roadmap|pending|next (?:steps?|audit|test|period|phase))\b/i;
const isPlan = (p) => PLANNED_LABEL.test(p.label || (p.heading ? '' : p.section)) || (PLANNED.test(p.body) && !EXC_BEFORE.test(p.body) && !NOT_DONE.test(p.body));

/** Splits a passage into the part that includes things and the part that excludes them. */
export function polarity(p) {
  if (/^\s*(none|n\/a|not applicable|no exclusions?)\b/i.test(p.body) && EXC_LABEL.test(p.label || p.section)) return { inc: '', exc: '' };
  if (EXC_LABEL.test(p.label) || (!p.label && EXC_LABEL.test(p.section) && !p.heading)) return { inc: '', exc: p.body };
  if (PLANNED_LABEL.test(p.label || (p.heading ? '' : p.section))) return { inc: '', exc: '' };
  let inc = '';
  let exc = '';
  const body = p.body.replace(/\b(?:no|nor|without(?: any)?|never any)\s+((?:[\p{L}-]+\s*){1,3})/giu, (all, next) => { const what = findDataTypes(next).length ? next : ''; if (!what) return all; exc += ` ${what}`; return ' '; });
  // Clauses joined by "but" or a semicolon can point in different directions.
  for (const clause of body.split(/(?<=[a-z0-9)][.!?])\s+(?=[A-Z])|;\s+|,\s+(?=which (?:is|are|was|were|has|have|does|do|did|can|could) ?not\b)|,?\s+(?:but|however|whereas|although|though|while|whilst)\s+(?!not\b)/i)) {
    const before = clause.match(EXC_BEFORE) || clause.match(NOT_DONE);
    const after = clause.match(EXC_AFTER);
    // "Not hosted outside Germany" is a limit on where, not an exclusion of Germany.
    if (before && !clause.match(EXC_BEFORE) && /^\W*(?:\w+\W+){0,3}(?:outside|beyond|unless|except|without|other than|longer than|for any)\b(?!\W+(?:the |this |our |its )?(?:\w+ )?scope)/i.test(clause.slice(before.index + before[0].length))) continue;
    if (before) exc += ` ${clause}`;
    else if (after) {
      const start = after.index + after[0].length;
      // An exclusion in brackets ends with the bracket.
      const open = Math.max(clause.lastIndexOf('(', after.index), clause.lastIndexOf('[', after.index));
      const inside = open >= 0 && !/[)\]]/.test(clause.slice(open, after.index));
      const close = inside ? clause.slice(start).search(/[)\]]/) : -1;
      const rest = clause.slice(start, close >= 0 ? start + close : undefined);
      inc += ` ${clause.slice(0, after.index)}${close >= 0 ? clause.slice(start + close + 1) : ''}`;
      if (!(HANDLING.test(after[0]) && CONDITION.test(rest))) exc += ` ${rest}`;
    }
    else if (!PLANNED.test(clause)) inc += ` ${clause}`;
  }
  return { inc: inc.trim(), exc: exc.trim() };
}

/* ---------------------------------------------------------------- entities */

const FORM = '(?:Inc\\.?|Incorporated|LLC|L\\.L\\.C\\.|LLP|Ltd\\.?|Limited|PLC|plc|Corp\\.?|Corporation|GmbH(?: & Co\\. KG)?|AG|SE|SARL|S\\.A\\.R\\.L\\.|SAS|S\\.A\\.S\\.|SA|S\\.A\\.|S\\.p\\.A\\.|SpA|S\\.r\\.l\\.|SRL|B\\.V\\.|BV|N\\.V\\.|NV|Oy|AB|ApS|A/S|Pty Ltd\\.?|Pte\\.? Ltd\\.?)';
const ENTITY = new RegExp(`(?:[A-Z][\\p{L}\\p{N}&'’-]*,?\\s+){1,5}?${FORM}(?![\\p{L}])`, 'gu');
const ENTITY_LABEL = /^(issued to|report on|prepared for|client|customer tested|service organi[sz]ation|organi[sz]ation|certificate holder|certified (?:organi[sz]ation|company)|holder|legal entity|company(?: name)?|supplier|vendor|processor|data processor|service provider|provider|tested (?:company|organi[sz]ation)|audited (?:entity|company)|entity)$/i;
const OTHER_PARTY = /\b(auditor|assessor|certification body|issued by|prepared by|tester|testing (?:firm|company)|controller|data controller|customer|accredit)/i;
const ENTITY_CUE = /\b(issued to|certif(?:y|ies) that|prepared for|on behalf of|management of|system of|assessment of|audit of|examination of|test(?:ing)? of|between|processor|service organi[sz]ation|the supplier|operated by|provided by)\b/i;

/** "Acme Systems GmbH" in a heading is a company, not a list of systems. */
const withoutCompany = (s) => s.replace(/\b(?:systems?|services?|products?|applications?|platforms?|modules?)\s+(?:inc|llc|ltd|limited|plc|corp|corporation|gmbh|ag|se|sarl|sas|sa|bv|b\.v|nv|oy|ab|aps)\b/gi, '');

/** "A subsidiary of Acme GmbH", "does not apply to Acme GmbH" and "Acme GmbH was not tested" name the company without covering it. */
const RELATED = /\b(?:parent(?: company)?|subsidiar(?:y|ies)|affiliates?|divisions?|branch(?:es)?|(?:sister|group|holding) compan(?:y|ies)|shareholders?|owners?|predecessor|successor|resellers?|partners?|spin-?off) (?:of|to)\s+(?:the\s+)?$|\b(?:owned|controlled|acquired|held) by\s+$/i;
const LEFT_OUT = /(?:\b(?:except(?:ing)?(?: for)?|excluding|with the (?:exception|exclusion) of|other than|apart from|aside from|but not|not including|not (?:issued|addressed|prepared) (?:to|for))|(?:\bnot|n't)(?: \w+)? (?:cover|include|extend to|apply to|relate to|address|assess|test|examine|audit|certify))\s+(?:the\s+)?$/i;
const NOT_PART = /^\s*,?\s*(?:(?:is|are|was|were|has|have|did|does|do|remains?)(?:n't| not)\b(?!\s+only\b)|(?:is|was|remains?) (?:\w+ )?(?:excluded|out[- ]of[- ]scope|outside)\b)/i;

/** Skips the auditor, the tester and the customer: only the supplier's own company counts. */
function isSupplierSide(body, m) {
  const after = body.slice(m.index + m[0].length, m.index + m[0].length + 40);
  const before = body.slice(Math.max(0, m.index - 45), m.index);
  if (RELATED.test(before) || LEFT_OUT.test(before) || NOT_PART.test(after)) return false;
  if (/^\s*\(\s*(?:the |hereinafter )?["“'‘]?(?:data )?(?:processor|supplier|vendor|provider|service provider|service organi[sz]ation|company)/i.test(after)) return true;
  if (/^\s*\(\s*(?:the |hereinafter )?["“'‘]?(?:data )?(?:controller|customer|client|auditor|tester|buyer)/i.test(after)) return false;
  return !/(?:auditor|assessor|tester|(?:issued|prepared|performed|conducted|audited|tested|carried out) by|certification body|controller|customer)[\s,:("“]*$/i.test(before);
}

const cleanEntity = (s) => tidy(s).replace(/^(?:The|This|That|For|Of|By|To|And|Between|Report|Certificate|Supplier|Processor|Company)\s+(?=[A-Z])/, '').replace(/[,;]+$/, '');

/* ----------------------------------------------------------------- services */

const SERVICE_LABEL = /\b(services?|products?|systems?|applications?|platforms?|modules?|scope|in scope|targets?|coverage)\b/i;
const SCOPE_CUE = /\b(cover(?:s|ed|ing)?|includ(?:e|es|ed|ing)|appl(?:y|ies) to|in scope|scope|tested|assessed|examined|relat(?:es|ing) to|provision of|for the use of|limited to)\b/i;
const PLACE_CUE = /\b(countr(?:y|ies)|regions?|locations?|jurisdictions?|territor(?:y|ies)|host(?:ed|ing)|data cent(?:er|re)s?|operat(?:ed|ions)|scope|cover(?:s|ed)?|appl(?:y|ies)|process(?:ed|ing)?|stored?|transfer(?:s|red)?)\b/i;
const DATA_CUE = /\b(data|records|information|process(?:es|ed|ing)?|categor(?:y|ies)|cover(?:s|ed)?|scope|details)\b/i;

const splitList = (s) =>
  s.split(/,\s*(?:and\s+|or\s+)?|;\s*|\s+(?:and|or)\s+|\s+&\s+/).map((x) => tidy(x).replace(/^(?:the|its|a|an)\s+/i, '').replace(/[.:]+$/, '')).filter(Boolean);

const looksLikePlace = (s) => findPlaces(s).length > 0;
const looksLikeData = (s) => findDataTypes(s).length > 0 || /\bdata\b|\brecords\b/i.test(s);
const trimService = (s) => tidy(s.replace(/\b(?:service|services|platform|application|module|product|system)\b\.?$/i, '').replace(/\((?:web|api|mobile)[^)]*\)$/i, ''));

/** "Acme Payroll Lite" is another product than "Acme Payroll". "Acme Payroll Service" is not. */
const PLAIN_NEXT = /^(?:services?|platform|applications?|apps?|modules?|products?|systems?|software|suite|solutions?|api|web|portal|environment|production|version|release|included|covered|tested|yes|scope|data|[a-z]{1,3}|this|that|with|from|have|which)$/i;
function isLongerName(after) {
  const next = after.match(/^\s+([A-Z][\p{L}\p{N}-]*)/u);
  return !!next && !PLAIN_NEXT.test(next[1]) && !findPlaces(after.slice(0, 40)).length;
}

/** Lines are joined for reading, so a capital letter after the name can simply be the next line. */
const endsLine = (text, name) => text.split('\n').some((l) => tidy(l).toLowerCase().endsWith(name.toLowerCase()));

/** Product names in a piece of text: the requested service if mentioned, otherwise names sharing the supplier's brand. */
function servicesIn(text, scope, labelled, pageText = null) {
  const found = [];
  const t = tidy(text);
  if (!t) return found;
  if (/\ball (?:of )?(?:the |its )?(?:supplier's )?(?:products and services|services and products|products|services)\b/i.test(t)) found.push('All services');
  const needed = tidy(scope?.service);
  if (needed && [...t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${needed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'))].some((m) => pageText === null || endsLine(pageText, needed) || !isLongerName(t.slice(m.index + m[0].length)))) found.push(needed);
  const brand = needed.split(' ')[0];
  if (brand && needed.includes(' ')) {
    const re = new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+[A-Z][\\p{L}\\p{N}-]*){1,3}`, 'gu');
    for (const m of t.match(re) || []) {
      const name = trimService(m);
      if (splitEntity(name).form || name.split(' ').length < 2) continue;
      if (!found.some((f) => compareServices(f, name) === 'same')) found.push(name);
    }
  }
  if (labelled) {
    for (const item of splitList(t)) {
      const name = trimService(item.split(/\s+(?:was|were|is|are|has|have|because|which|that|who|will|in its|used|when)\b/)[0]);
      const words = name.split(' ').length;
      if (words > 6 || name.length < 3 || looksLikePlace(name) || looksLikeData(name) || /\d{4}/.test(name)) continue;
      if (!/^[A-Z]/.test(name) || new RegExp(`${FORM}$`).test(name)) continue;
      if (!found.some((f) => compareServices(f, name) === 'same')) found.push(name);
    }
  }
  return found;
}

/** Last resort for exclusions: the service named only by its distinctive word, such as "the payroll module". */
function partialService(text, scope) {
  const parts = tidy(scope?.service).split(' ').slice(1).filter((w) => w.length > 3);
  if (!parts.length) return null;
  const re = new RegExp(`(?:[\\p{L}-]+\\s+)?${parts.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?:\\s+(?:module|service|component|system|features?|processing))?`, 'iu');
  const m = text.match(re);
  return m ? tidy(m[0]).replace(/^(?:the|our|its|and|or|for)\s+/i, '') : null;
}

/* ------------------------------------------------------------ document type */

export function guessType(name, pages) {
  const top = tidy(`${name.replace(/[_-]+/g, ' ')} ${(pages[0]?.text || '').slice(0, 700)}`);
  const all = tidy(pages.map((p) => p.text).join(' ')).slice(0, 6000);
  const score = {
    dpa: [/data processing (?:agreement|addendum|terms)/gi, /\b(?:DPA|processor|controller)\b/g],
    pentest: [/penetration test(?:ing)?|pentest/gi, /\b(?:testers?|vulnerabilit(?:y|ies)|exploit)\b/gi],
    certificate: [/certificate (?:of|number|no)|this certificate|certificate holder/gi, /\b(?:certif(?:y|ies|ied|ication)|accredit)/gi],
    audit: [/(?:independent|service) auditor|audit report|assurance report|type (?:ii|2|i|1)\b|\bSOC ?[123]\b|\bISAE\b/gi, /\b(?:audit(?:or|ed)?|examination|controls?)\b/gi],
  };
  const pts = Object.entries(score).map(([k, [strong, weak]]) => [k,
    (top.match(strong) || []).length * 6 + (all.match(strong) || []).length * 2 + Math.min((all.match(weak) || []).length, 4)]);
  pts.sort((a, b) => b[1] - a[1]);
  return pts[0][1] >= 6 ? pts[0][0] : 'other';
}

/* ------------------------------------------------------------------ extract */

/**
 * @param {{page:number,text:string}[]} pages text of each page, lines separated by \n
 * @param {{name:string,type?:string,scope?:object}} opts the scope only tells us which names to look for
 */
export function extractFacts(pages, { name = '', type, scope } = {}) {
  const docType = type || guessType(name, pages);
  if (!isReadable(pages)) return { readable: false, type: docType, facts: [] };
  const facts = [];
  const seen = new Set();
  const add = (field, value, p, extra = {}) => {
    const v = tidy(value);
    const key = `${field}|${v.toLowerCase()}|${extra.options ? extra.options.join() : ''}`;
    if ((!v && !extra.options) || seen.has(key)) return;
    if (!quoteIsOnPage(pages, p.page, p.quote)) return;
    seen.add(key);
    facts.push({ id: `f${facts.length + 1}`, field, value: v || null, page: p.page, status: 'draft', ...extra, ...excerpt(tidy(p.quote), { field, value: v, ...extra }) });
  };
  const addDate = (field, d, p) => (d.options ? add(field, '', p, { options: d.options }) : add(field, d.value, p));
  const list = passages(pages);

  for (const p of list) {
    const { inc, exc } = polarity(p);
    const about = `${p.label} ${p.section}`;

    // 1. Legal entity
    if (!OTHER_PARTY.test(p.label)) {
      const wanted = [...new Set([...p.body.matchAll(ENTITY)].filter((m) => isSupplierSide(p.body, m)).map((m) => cleanEntity(m[0])))];
      if (ENTITY_LABEL.test(p.label)) (wanted.length ? wanted : [splitList(p.body)[0]]).filter(Boolean).forEach((n) => add('entity', n, p));
      else if (ENTITY_CUE.test(p.body)) wanted.filter((n) => !scope?.supplier || compareEntities(n, scope.supplier) !== 'different').forEach((n) => add('entity', n, p));
    }

    // 2 and 6. Service, included or excluded
    const labelledScope = SERVICE_LABEL.test(p.label) && !ENTITY_LABEL.test(p.label) && !/countr|region|location|jurisdiction|data/i.test(p.label);
    const excLabelled = EXC_LABEL.test(p.label) || (!p.label && EXC_LABEL.test(p.section));
    const processed = docType === 'dpa' && /\b(?:process(?:es|ed|ing)?|handles?|stores?)\b/i.test(p.body);
    if (labelledScope || processed || SCOPE_CUE.test(p.body) || SERVICE_LABEL.test(withoutCompany(p.section))) servicesIn(inc, scope, labelledScope && !excLabelled, pages.find((x) => x.page === p.page).text).forEach((s) => add('service', s, p));
    if (exc) {
      const hits = servicesIn(exc, scope, excLabelled);
      hits.forEach((s) => add('service_excluded', s, p));
      if (!hits.some((s) => scope?.service && compareServices(s, scope.service) === 'same')) {
        const part = partialService(exc, scope);
        if (part && !hits.some((h) => compareServices(h, part) !== 'different')) add('service_excluded', part, p);
      }
    }

    // 3 and 6. Countries and jurisdictions
    const placeContext = PLACE_CUE.test(about) || PLACE_CUE.test(p.body);
    if (placeContext && !/address|registered office|laws? of|governing law|courts? of/i.test(`${p.label} ${p.body}`)) {
      findPlaces(inc).forEach((c) => add('country', c, p));
      findPlaces(exc).forEach((c) => add('country_excluded', c, p));
    }

    // 4 and 6. Data categories
    if (DATA_CUE.test(about) || DATA_CUE.test(p.body)) {
      const named = findDataTypes(inc);
      const limited = named.length > 1 && /\b(?:namely|limited to|only|specifically|consisting of|the following|i\.e\.)/i.test(inc);
      named.filter((d) => !(limited && d === GENERIC_DATA)).forEach((d) => add('data', d, p));
      findDataTypes(exc).forEach((d) => add('data_excluded', d, p));
    }

    // 5. Dates
    const line = `${p.label} ${p.body}`;
    const ds = datesIn(p.body);
    if (ds.length && !isPlan(p) && !/\b(?:last|previous|prior|former|superseded)\b/i.test(p.label)) {
      if (docType === 'audit' && /\bperiod\b|throughout|from .* (?:to|through)/i.test(line)) addDate('period_end', ds[ds.length - 1], p);
      if (docType === 'pentest' && /\b(test(?:ed|ing)?|performed|conducted|carried out|assessment|engagement|window)\b/i.test(line) && !/report date|issued|published/i.test(p.label)) addDate('tested_on', ds[ds.length - 1], p);
      if (docType === 'certificate' || docType === 'dpa' || docType === 'other') {
        const until = p.body.match(new RegExp(`(?:until|through|expir\\w*(?: on| date)?|ends? on|to)\\s*:?\\s*(${DATE_SRC})`, 'i'));
        const from = p.body.match(new RegExp(`(?:from|effective(?: date| as of| on| from)?|as of|issued on|commenc\\w*(?: on)?|since|with effect from${docType === 'certificate' ? '' : '|dated'})\\s*:?\\s*(${DATE_SRC})`, 'i'));
        if (/expir|valid (?:until|to|through)|end date|validity end/i.test(p.label)) addDate('valid_until', ds[ds.length - 1], p);
        else if (/valid from|effective|issue(?:d| date)|date of issue|start date|commence|in force/i.test(p.label)) {
          addDate('valid_from', ds[0], p);
          if (ds.length > 1) addDate('valid_until', ds[ds.length - 1], p);
        } else if (/validity|term|period/i.test(p.label) && ds.length > 1) { addDate('valid_from', ds[0], p); addDate('valid_until', ds[1], p); }
        else {
          if (from && /valid|effective|force|issued|certif|agreement|commenc|effect/i.test(p.body)) addDate('valid_from', parseDate(from[1]), p);
          if (until && /valid|expir|force|effect|end/i.test(p.body)) addDate('valid_until', parseDate(until[1]), p);
        }
      }
    }
    if ((docType === 'dpa' || docType === 'other') && /\b(?:remains?|continues?|stays?|is) in (?:full )?(?:force|effect)\b.*\b(?:until (?:it is )?terminated|until termination|for the (?:full )?(?:term|duration)|for as long as|as long as)\b/i.test(p.body)) add('valid_until', 'open', p);
  }

  return { readable: true, type: docType, ...keepRelevant(relevantFirst(facts, scope), scope) };
}

const OTHERS = 6;

/**
 * A long report can name a hundred services. A person should only review what matters for this request,
 * plus a few others for context. Company, dates and exclusions are always kept.
 */
function keepRelevant(facts, scope) {
  if (!scope?.supplier) return { facts, skipped: 0 };
  const matters = {
    service: (v) => compareServices(v, scope.service) !== 'different',
    country: (v) => (scope.countries || []).some((c) => placeCovers(v, c)),
    data: (v) => (scope.dataTypes || []).some((d) => dataCovers(v, d)),
  };
  const others = {};
  const kept = facts.filter((f) => {
    if (!matters[f.field] || matters[f.field](f.value)) return true;
    others[f.field] = (others[f.field] || 0) + 1;
    return others[f.field] <= OTHERS;
  });
  return { facts: kept, skipped: facts.length - kept.length };
}

const LONG = 340;

/** Cuts a very long passage down to the words around the value. The result is still an exact quotation. */
function excerpt(quote, fact) {
  if (quote.length <= LONG) return { quote };
  const at = findInQuote(quote, fact) || [0, 0];
  let a = Math.max(0, at[0] - 130);
  let b = Math.min(quote.length, Math.max(at[1] + 130, a + 200));
  if (a > 0) a = quote.indexOf(' ', a) + 1;
  if (b < quote.length) b = quote.lastIndexOf(' ', b);
  if (a >= at[0] && at[0]) a = at[0];
  if (b < at[1]) b = at[1];
  return { quote: quote.slice(a, b), ...(a > 0 ? { cutStart: true } : {}), ...(b < quote.length ? { cutEnd: true } : {}) };
}

/** Facts about the request come first, so the reviewer sees what matters. */
function relevantFirst(facts, scope) {
  const order = ['entity', 'service', 'service_excluded', 'country', 'country_excluded', 'data', 'data_excluded', 'period_end', 'tested_on', 'valid_from', 'valid_until'];
  const touches = (f) => {
    if (!scope) return 0;
    if (f.field.startsWith('service')) return compareServices(f.value, scope.service || '') === 'different' ? 1 : 0;
    if (f.field.startsWith('country')) return (scope.countries || []).includes(f.value) || !COUNTRIES[f.value] ? 0 : 1;
    if (f.field.startsWith('data')) return (scope.dataTypes || []).includes(f.value) || f.value.startsWith('Personal data') ? 0 : 1;
    return 0;
  };
  return facts.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field) || touches(a) - touches(b));
}

/** Where in the quote is the value? Used to highlight it. Returns [start, end] or null. */
export function findInQuote(quote, fact) {
  if (/^(period_end|tested_on|valid_)/.test(fact.field)) {
    if (fact.value === 'open') { const m = quote.match(/(?:remains?|continues?|stays?|is) in (?:full )?(?:force|effect)[^.;]*/i); return m ? [m.index, m.index + m[0].length] : null; }
    const hits = [...quote.matchAll(new RegExp(DATE_SRC, 'g'))];
    const m = hits.reverse().find((h) => { const d = parseDate(h[0]); return d.value ? d.value === fact.value : (d.options || []).includes(fact.value) || fact.options?.some((o) => d.options?.includes(o)); });
    return m ? [m.index, m.index + m[0].length] : null;
  }
  const v = fact.value || '';
  const generic = v === GENERIC_DATA ? ['personal data', 'personal information', 'personally identifiable information', 'PII'] : [];
  const terms = [v, ...(COUNTRIES[v] || []), ...(REGION_WORDS[v] || []), ...(DATA_TYPES[v]?.words || []), ...generic, ...(v === 'All services' ? ['all services', 'all products', 'all of the services'] : [])];
  for (const t of terms) {
    const code = /^[A-Z.]{2,6}$/.test(t);
    const m = t && quote.match(new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, code ? 'u' : 'iu'));
    if (m) return [m.index, m.index + m[0].length];
  }
  return null;
}
