/**
 * Grounds coverage engine.
 *
 * Decides whether a set of supplier documents covers one specific request, using fixed rules only.
 * It assesses six dimensions for every requirement: legal entity, service, countries, data
 * categories, dates, and explicit exclusions.
 *
 * Ground rules
 *  - Only facts that a person confirmed AND that carry a quote and a page number can cover anything.
 *  - A document counts only if it names the right legal entity, covers the service and is in force.
 *  - An explicit exclusion beats a general inclusion, even one made in another document.
 *  - Missing, ambiguous or unconfirmed facts are never coverage.
 *  - Several documents may cover a request together, by scope or by time.
 */
import { compareEntities, compareServices, dataCovers, GENERIC_DATA, placeCovers, sayPlace } from './vocab.js';

export const STATUS = ['gap', 'expired', 'conflicting', 'unverified', 'covered'];
export const RELIANCE_MONTHS = 12;

export const DOC_TYPES = {
  audit: 'Security audit report',
  certificate: 'Security certificate',
  pentest: 'Penetration test',
  dpa: 'Data processing agreement',
  other: 'Other document',
};

export const REQUIREMENTS = [
  {
    id: 'security',
    name: 'Security assurance',
    accepts: ['audit', 'certificate'],
    needs: ['entity', 'service', 'country', 'dates', 'exclusions'],
    through: 'start',
    rule: 'An independent audit report or certificate, in force when the supplier is approved and when the contract starts.',
  },
  {
    id: 'pentest',
    name: 'Penetration test',
    accepts: ['pentest'],
    needs: ['entity', 'service', 'dates', 'exclusions'],
    through: 'start',
    rule: `A test of this service, finished no more than ${RELIANCE_MONTHS} months before approval and contract start.`,
  },
  {
    id: 'dpa',
    name: 'Data processing agreement',
    accepts: ['dpa'],
    needs: ['entity', 'service', 'country', 'data', 'dates', 'exclusions'],
    through: 'end',
    rule: 'An agreement that names every data category and country, in force for the whole contract.',
  },
];

/* ------------------------------------------------------------------ dates */

const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const isDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const showDate = (s) => {
  if (!isDate(s)) return String(s || '');
  const [y, m, d] = s.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
const MIN = '0000-01-01';
const MAX = '9999-12-31';

/* ------------------------------------------------------------------ facts */

/** A fact can support coverage only if a person confirmed it and it can be traced to a page. */
export const isTraceable = (f) => !!f && f.status === 'confirmed' && !!f.value && !!String(f.quote || '').trim() && Number(f.page) >= 1;

const confirmed = (doc, field) => (doc.facts || []).filter((f) => f.field === field && isTraceable(f));
const waiting = (doc, field) => (doc.facts || []).filter((f) => f.field === field && f.status !== 'rejected' && !isTraceable(f));

const trace = (doc, facts) =>
  facts.map((f) => ({
    docId: doc.id, docName: doc.name, factId: f.id, field: f.field, value: f.value,
    quote: f.quote, cutStart: f.cutStart, cutEnd: f.cutEnd, page: f.page, confirmed: isTraceable(f), confirmedBy: f.confirmedBy || null, confirmedAt: f.confirmedAt || null,
  }));

// A name such as "Inc." already ends in a full stop.
const out = (status, reason, facts = [], extra = {}) => ({ status, reason: reason.replace(/\.\.(?=\s|$)/g, '.'), facts, ...extra });
const lower = (d) => d[0].toLowerCase() + d.slice(1);
const quoteList = (facts) => [...new Set(facts.map((f) => `"${f.value}"`))].join(' and ');

/* ------------------------------------------------------- 1. legal entity */

function assessEntity(doc, supplier) {
  const facts = confirmed(doc, 'entity');
  const drafts = waiting(doc, 'entity');
  if (!facts.length) {
    return drafts.length
      ? out('unverified', `${doc.name} appears to name ${quoteList(drafts)}, but nobody has confirmed it.`, trace(doc, drafts))
      : out('unverified', `No confirmed legal entity in ${doc.name}.`);
  }
  const rel = facts.map((f) => ({ f, r: compareEntities(f.value, supplier) }));
  const same = rel.filter((x) => x.r === 'same');
  if (same.length) {
    // Two companies named in one sentence is a list. Named in different places, it is a contradiction.
    const clash = rel.filter((x) => (x.r === 'different-form' || x.r === 'different') && !same.some((s) => s.f.quote === x.f.quote));
    if (clash.length) {
      return out('conflicting', `${doc.name} names both ${supplier} and ${quoteList(clash.map((c) => c.f))} as the company covered.`, trace(doc, [same[0].f, ...clash.map((c) => c.f)]));
    }
    return out('covered', `${doc.name} is issued to ${same[0].f.value}.`, trace(doc, [same[0].f]));
  }
  const form = rel.find((x) => x.r === 'different-form');
  if (form) return out('gap', `${doc.name} is issued to ${form.f.value}. That is a different legal entity from ${supplier}.`, trace(doc, [form.f]));
  const vague = rel.find((x) => x.r === 'ambiguous');
  if (vague) return out('unverified', `${doc.name} says "${vague.f.value}" without the full legal name, so it may be a different company from ${supplier}.`, trace(doc, [vague.f]));
  return out('gap', `${doc.name} is issued to ${rel[0].f.value}, not ${supplier}.`, trace(doc, [rel[0].f]));
}

/* ------------------------ 2, 3, 4 and 6. service, countries, data, limits */

const serviceMatch = (s, n) => ({ same: 'explicit', all: 'general', ambiguous: 'ambiguous' })[compareServices(s, n)] || null;
const countryMatch = (s, n) => ({ exact: 'explicit', region: 'general' })[placeCovers(s, n)] || null;
const dataMatch = (s, n) => ({ exact: 'explicit', general: 'general', 'too-broad': 'too-broad' })[dataCovers(s, n)] || null;
const MATCH = { service: serviceMatch, country: countryMatch, data: dataMatch };

/** Does an exclusion hit this need? Excluding personal data in general also excludes sensitive data. */
function exclusionHit(kind, stated, needed) {
  const m = MATCH[kind](stated, needed);
  if (m === 'too-broad') return 'general';
  return m;
}

/** What one document says about one needed service, country or data category. */
function assessElement(doc, kind, needed) {
  const match = MATCH[kind];
  const called = kind === 'country' ? sayPlace(needed) : needed;
  const inc = confirmed(doc, kind).map((f) => ({ f, m: match(f.value, needed) })).filter((x) => x.m);
  const exc = confirmed(doc, `${kind}_excluded`).map((f) => ({ f, m: exclusionHit(kind, f.value, needed) })).filter((x) => x.m);
  const excDraft = waiting(doc, `${kind}_excluded`).filter((f) => exclusionHit(kind, f.value, needed));
  const incDraft = waiting(doc, kind).filter((f) => match(f.value, needed));

  const byName = inc.filter((x) => x.m === 'explicit');
  const broadly = inc.filter((x) => x.m === 'general');
  const hit = exc.filter((x) => x.m !== 'ambiguous');
  const maybeHit = exc.filter((x) => x.m === 'ambiguous');

  if (hit.length && byName.length) {
    return out('conflicting', `${doc.name} both includes and excludes ${called}.`, trace(doc, [byName[0].f, hit[0].f]), { level: 'conflict' });
  }
  if (hit.length) {
    const despite = broadly.length ? `, despite the general wording "${broadly[0].f.value}"` : '';
    return out('gap', `${doc.name} explicitly excludes ${called}${despite}.`, trace(doc, [hit[0].f, ...broadly.slice(0, 1).map((x) => x.f)]), { level: 'excluded' });
  }
  if (excDraft.length) {
    return out('unverified', `${doc.name} may exclude ${called}. Review that passage first.`, trace(doc, excDraft), { level: 'maybe-excluded' });
  }
  if (maybeHit.length) {
    return out('unverified', `${doc.name} excludes "${maybeHit[0].f.value}", which may refer to ${called}.`, trace(doc, [maybeHit[0].f]), { level: 'maybe-excluded' });
  }
  if (byName.length) return out('covered', `${doc.name} names ${called}.`, trace(doc, [byName[0].f]), { level: 'explicit' });
  if (broadly.length) return out('covered', `${doc.name} covers ${called} under "${broadly[0].f.value}".`, trace(doc, [broadly[0].f]), { level: 'general' });

  const broad = inc.find((x) => x.m === 'too-broad');
  if (incDraft.some((f) => match(f.value, needed) !== 'too-broad')) {
    return out('unverified', `${doc.name} appears to mention ${called}, but nobody has confirmed it.`, trace(doc, incDraft), { level: 'draft' });
  }
  if (broad) {
    return out('gap', `${doc.name} only says "${GENERIC_DATA.replace(' (general)', '').toLowerCase()}". Sensitive data such as ${lower(needed)} must be named.`, trace(doc, [broad.f]), { level: 'too-broad' });
  }
  const vague = inc.find((x) => x.m === 'ambiguous');
  if (vague) return out('unverified', `${doc.name} mentions "${vague.f.value}", which is not clearly ${called}.`, trace(doc, [vague.f]), { level: 'ambiguous' });
  return out('gap', `${doc.name} does not mention ${called}.`, [], { level: 'silent' });
}

/* --------------------------------------------------------------- 5. dates */

function single(doc, field) {
  const facts = confirmed(doc, field);
  const values = [...new Set(facts.map((f) => f.value))];
  return { facts, values, value: values.length === 1 ? values[0] : null, clash: values.length > 1, drafts: waiting(doc, field) };
}

/** When can this document be relied on? Returns { from, until } or a problem. */
export function reliancePeriod(doc) {
  const need = { audit: ['period_end'], pentest: ['tested_on'], certificate: ['valid_from', 'valid_until'], dpa: ['valid_from', 'valid_until'] }[doc.type];
  const label = { period_end: 'end of the audit period', tested_on: 'test date', valid_from: 'start date', valid_until: 'end date' };
  if (!need) return { problem: out('unverified', `${doc.name} is not a type of document this check can date.`) };
  const got = Object.fromEntries(need.map((n) => [n, single(doc, n)]));
  for (const n of need) {
    const g = got[n];
    if (g.clash) return { problem: out('conflicting', `${doc.name} gives different dates for the ${label[n]}: ${g.values.map(showDate).join(' and ')}.`, trace(doc, g.facts)) };
  }
  for (const n of need) {
    const g = got[n];
    if (!g.value) {
      return { problem: g.drafts.length
        ? out('unverified', `The ${label[n]} of ${doc.name} is waiting for review.`, trace(doc, g.drafts))
        : out('unverified', `No confirmed ${label[n]} in ${doc.name}.`) };
    }
    if (g.value !== 'open' && !isDate(g.value)) return { problem: out('unverified', `The ${label[n]} of ${doc.name} is not a clear date.`, trace(doc, g.facts)) };
  }
  if (doc.type === 'audit') {
    const until = addMonths(got.period_end.value, RELIANCE_MONTHS);
    return { from: MIN, until, facts: trace(doc, got.period_end.facts.slice(0, 1)), note: `the audit period ended on ${showDate(got.period_end.value)} and is accepted for ${RELIANCE_MONTHS} months` };
  }
  if (doc.type === 'pentest') {
    const until = addMonths(got.tested_on.value, RELIANCE_MONTHS);
    return { from: got.tested_on.value, until, facts: trace(doc, got.tested_on.facts.slice(0, 1)), note: `testing finished on ${showDate(got.tested_on.value)} and is accepted for ${RELIANCE_MONTHS} months` };
  }
  const end = got.valid_until.value;
  return {
    from: got.valid_from.value,
    until: end === 'open' ? MAX : end,
    facts: trace(doc, [got.valid_from.facts[0], got.valid_until.facts[0]]),
    note: end === 'open' ? `in force from ${showDate(got.valid_from.value)} until terminated` : `valid from ${showDate(got.valid_from.value)} to ${showDate(end)}`,
  };
}

export function neededWindow(req, scope) {
  if (req.through === 'end') return { from: scope.start, to: scope.end, fromLabel: 'the contract starts', toLabel: 'the contract ends' };
  const to = scope.start > scope.approval ? scope.start : scope.approval;
  return { from: scope.approval, to, fromLabel: 'approval', toLabel: 'the contract starts' };
}

/** Can these documents, one after another, cover the whole window? */
function assessSpan(docs, req, scope) {
  const win = neededWindow(req, scope);
  const dated = docs.map((doc) => ({ doc, p: reliancePeriod(doc) }));
  const good = dated.filter((d) => !d.p.problem);
  const used = [];
  let cursor = win.from;
  while (cursor <= win.to) {
    const at = cursor;
    const best = good.filter((d) => d.p.from <= at && d.p.until >= at).sort((a, b) => (a.p.until < b.p.until ? 1 : -1))[0];
    if (!best) break;
    used.push(best);
    if (best.p.until >= win.to) {
      const reason = used.length === 1
        ? `${best.doc.name}: ${best.p.note}.`
        : `${used.map((u) => u.doc.name).join(' and ')} together run without a break until ${showDate(best.p.until)}.`;
      return out('covered', reason, used.flatMap((u) => u.p.facts), { used: used.map((u) => u.doc.id), until: best.p.until });
    }
    cursor = nextDay(best.p.until);
  }
  const problem = ['conflicting', 'unverified'].map((s) => dated.find((d) => d.p.problem && d.p.problem.status === s)).find(Boolean);
  if (problem) return problem.p.problem;
  if (used.length) {
    const last = used[used.length - 1];
    return out(req.through === 'end' ? 'gap' : 'expired', `${last.doc.name} ends on ${showDate(last.p.until)}, before ${win.toLabel} on ${showDate(win.to)}.`, last.p.facts);
  }
  const lapsed = good.filter((d) => d.p.until < win.from).sort((a, b) => (a.p.until < b.p.until ? 1 : -1))[0];
  if (lapsed) {
    return out('expired', `${lapsed.doc.name} stopped being valid on ${showDate(lapsed.p.until)}, before ${win.fromLabel} on ${showDate(win.from)} (${lapsed.p.note}).`, lapsed.p.facts);
  }
  const late = good[0];
  return late
    ? out('gap', `${late.doc.name} only starts on ${showDate(late.p.from)}, after ${win.fromLabel} on ${showDate(win.from)}.`, late.p.facts)
    : out('unverified', 'No document with confirmed dates.');
}

/* ------------------------------------------------- combining the documents */

const worstFirst = (list) => ['conflicting', 'unverified', 'expired', 'gap'].map((s) => list.find((x) => x.status === s)).find(Boolean);

/** Joins what several documents say about one service, country or data category. */
function combineElement(docs, kind, needed) {
  const said = docs.map((doc) => ({ doc, r: assessElement(doc, kind, needed) }));
  const byName = said.filter((x) => x.r.status === 'covered' && x.r.level === 'explicit');
  if (byName.length) return { docs: byName.map((x) => x.doc), result: byName[0].r };
  // An explicit exclusion anywhere beats an inclusion that is only general.
  const excluded = said.find((x) => x.r.level === 'excluded' || x.r.level === 'conflict' || x.r.level === 'maybe-excluded');
  const broadly = said.filter((x) => x.r.status === 'covered');
  if (excluded) {
    if (broadly.length) {
      const b = broadly[0].r.facts[0];
      return { docs: [], result: { ...excluded.r, reason: `${excluded.r.reason} ${broadly[0].doc.name} only includes it in general terms ("${b.value}").`, facts: [...excluded.r.facts, ...broadly[0].r.facts] } };
    }
    return { docs: [], result: excluded.r };
  }
  if (broadly.length) return { docs: broadly.map((x) => x.doc), result: broadly[0].r };
  return { docs: [], result: worstFirst(said.map((x) => x.r)) };
}

const blockedBy = (r) => out(r.status === 'covered' ? 'gap' : r.status, `No document counts here yet. ${r.reason}`, r.facts, { blocked: true });

/* ---------------------------------------------------- 6. exclusions summary */

function assessExclusions(docs, scope) {
  const needs = [['service', scope.service], ...scope.countries.map((c) => ['country', c]), ...scope.dataTypes.map((d) => ['data', d])];
  const drafts = [];
  const hits = [];
  const clear = [];
  for (const doc of docs) {
    for (const kind of ['service', 'country', 'data']) {
      drafts.push(...trace(doc, waiting(doc, `${kind}_excluded`)));
      for (const f of confirmed(doc, `${kind}_excluded`)) {
        const touched = needs.filter(([k, n]) => k === kind && exclusionHit(k, f.value, n)).map(([, n]) => n);
        (touched.length ? hits : clear).push({ doc, f, touched });
      }
    }
  }
  if (hits.length) {
    const h = hits[0];
    const what = h.touched.includes(h.f.value) ? `${h.f.value}, which this request needs` : `"${h.f.value}", which affects ${h.touched.join(', ')}`;
    return out('gap', `${h.doc.name} excludes ${what}.`, hits.flatMap((x) => trace(x.doc, [x.f])));
  }
  if (drafts.length) return out('unverified', `${drafts.length} possible ${drafts.length === 1 ? 'exclusion is' : 'exclusions are'} waiting for review.`, drafts);
  if (clear.length) return out('covered', `Stated exclusions do not touch this request (${clear.map((c) => c.f.value).join(', ')}).`, clear.flatMap((x) => trace(x.doc, [x.f])));
  return out('none-stated', 'No exclusion is recorded for these documents. Silence is not counted as coverage.');
}

/* ------------------------------------------------------------------ verdict */

export function validateScope(s) {
  const e = [];
  if (!String(s?.supplier || '').trim()) e.push('Enter the supplier legal entity.');
  if (!String(s?.service || '').trim()) e.push('Enter the service being approved.');
  if (!Array.isArray(s?.countries) || !s.countries.length) e.push('Choose at least one country.');
  if (!Array.isArray(s?.dataTypes) || !s.dataTypes.length) e.push('Choose at least one data category.');
  for (const [k, l] of [['approval', 'approval date'], ['start', 'contract start'], ['end', 'contract end']]) if (!isDate(s?.[k])) e.push(`Enter a valid ${l}.`);
  if (isDate(s?.start) && isDate(s?.end) && s.end < s.start) e.push('The contract cannot end before it starts.');
  return e;
}

function assessRequirement(req, documents, scope) {
  const docs = documents.filter((d) => req.accepts.includes(d.type));
  const readable = docs.filter((d) => d.readable !== false);
  const cells = [];
  const add = (dim, need, r) => {
    let cell = { dim, need, ...r };
    // Last line of defence: nothing is ever shown as covered without a confirmed, traceable fact.
    if (cell.status === 'covered' && !cell.facts.some((f) => f.confirmed)) cell = { ...cell, status: 'unverified', reason: 'No confirmed fact supports this.' };
    cells.push(cell);
  };
  const wanted = [
    ['entity', scope.supplier], ['service', scope.service],
    ...scope.countries.map((c) => ['country', c]), ...scope.dataTypes.map((d) => ['data', d]),
    ['dates', req.through === 'end' ? 'Whole contract' : 'Approval and start'], ['exclusions', 'Stated limits'],
  ].filter(([dim]) => req.needs.includes(dim));

  if (!readable.length) {
    const r = docs.length
      ? out('unverified', `${docs[0].name} has no readable text. It needs a manual review and does not count.`)
      : out('gap', `No ${req.name.toLowerCase()} has been provided.`);
    wanted.forEach(([dim, need]) => add(dim, need, r));
    return finish(req, cells, docs, null, setAside(req, docs, scope, []));
  }

  const entity = readable.map((doc) => ({ doc, r: assessEntity(doc, scope.supplier) }));
  const rightEntity = entity.filter((x) => x.r.status === 'covered');
  const entityResult = rightEntity.length ? rightEntity[0].r : worstFirst(entity.map((x) => x.r));
  const ofEntity = rightEntity.map((x) => x.doc);

  const service = ofEntity.length ? combineElement(ofEntity, 'service', scope.service) : { docs: [], result: null };
  const standing = service.docs;
  const span = standing.length ? assessSpan(standing, req, scope) : null;
  // Once documents are in force, the proof comes from those, not from an older one that says the same.
  const live = span?.status === 'covered' ? standing.filter((d) => span.used.includes(d.id)) : null;
  const proof = (check) => { const r = live.map(check); return out('covered', r.map((x) => x.reason).join(' '), r.flatMap((x) => x.facts)); };

  for (const [dim, need] of wanted) {
    if (dim === 'entity') add(dim, need, live ? proof((d) => assessEntity(d, scope.supplier)) : entityResult);
    else if (dim === 'exclusions') add(dim, need, assessExclusions(standing.length ? standing : ofEntity.length ? ofEntity : readable, scope)); // only documents we rely on
    else if (!ofEntity.length) {
      // Still surface an exclusion of the service itself: it matters even in the wrong company's report.
      const own = dim === 'service' ? combineElement(readable, 'service', need).result : null;
      add(dim, need, own && own.level === 'excluded' ? own : blockedBy(entityResult));
    } else if (dim === 'service') add(dim, need, live ? proof((d) => assessElement(d, 'service', need)) : service.result);
    else if (!standing.length) add(dim, need, blockedBy(service.result));
    else if (dim === 'dates') add(dim, need, span);
    else {
      const el = combineElement(standing, dim, need);
      if (!el.docs.length) { add(dim, need, el.result); continue; }
      const time = assessSpan(el.docs, req, scope);
      if (time.status === 'covered') {
        const own = el.docs.map((d) => assessElement(d, dim, need)).filter((r) => time.used.includes(r.facts[0].docId));
        add(dim, need, out('covered', own.map((r) => r.reason).join(' '), own.flatMap((r) => r.facts)));
      } else add(dim, need, out(time.status, `${el.result.reason} But ${time.reason}`, [...el.result.facts, ...time.facts], { late: true }));
    }
  }
  return finish(req, cells, docs, span && span.status === 'covered' ? span.until : null, setAside(req, docs, scope, span?.used || []));
}

/** Every document that does not count for a requirement, and why. Nothing is ignored silently. */
function setAside(req, docs, scope, used) {
  return docs.filter((d) => !used.includes(d.id)).map((doc) => {
    const checks = doc.readable === false
      ? [out('unverified', `${doc.name} has no readable text. It needs a manual review.`)]
      : [assessEntity(doc, scope.supplier), assessElement(doc, 'service', scope.service), assessSpan([doc], req, scope)];
    const r = checks.find((c) => c.status !== 'covered');
    return r && { docId: doc.id, docName: doc.name, status: r.status, reason: r.reason, facts: r.facts };
  }).filter(Boolean);
}

function finish(req, cells, docs, until, aside) {
  const live = cells.filter((c) => c.status !== 'none-stated');
  const status = STATUS.find((s) => live.some((c) => c.status === s)) || 'gap';
  return { id: req.id, name: req.name, rule: req.rule, needs: req.needs, status, cells, documents: docs.map((d) => d.id), setAside: aside, until: status === 'covered' ? until : null };
}

/** The verdict for one case. Pure: the same input always gives the same answer. */
export function assess(scope, documents = []) {
  const errors = validateScope(scope);
  if (errors.length) return { ready: false, errors, requirements: [], counts: {}, renewals: [] };
  const requirements = REQUIREMENTS.map((r) => assessRequirement(r, documents, scope));
  const counts = Object.fromEntries(STATUS.map((s) => [s, 0]));
  requirements.forEach((r) => r.cells.forEach((c) => { if (c.status in counts) counts[c.status] += 1; }));
  const ready = requirements.every((r) => r.status === 'covered');
  const renewals = requirements.filter((r) => r.until && r.until < scope.end).map((r) => ({ id: r.id, name: r.name, until: r.until })).sort((a, b) => (a.until < b.until ? -1 : 1));
  const open = requirements.filter((r) => r.status !== 'covered');
  return {
    ready, errors: [], requirements, counts, renewals,
    headline: ready ? 'Covered' : 'Not covered',
    summary: ready
      ? `All ${requirements.length} requirements are covered for ${scope.service}.`
      : `${open.length} of ${requirements.length} requirements ${open.length === 1 ? 'is' : 'are'} not covered for ${scope.service}.`,
  };
}

const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

/** One precise sentence per open requirement: what document would close it. */
function askFor(r, scope) {
  const open = (dim) => r.cells.filter((c) => c.dim === dim && c.status !== 'covered' && c.status !== 'none-stated');
  // With the right company, service and dates in place, only the missing countries or data are needed.
  const fresh = ['entity', 'service', 'dates'].some((d) => open(d).length);
  const places = and((fresh ? scope.countries : open('country').map((c) => c.need)).map(sayPlace));
  const data = and((fresh ? scope.dataTypes : open('data').map((c) => c.need)).map(lower));
  const both = `${scope.supplier} and ${scope.service}`;
  const last = scope.start > scope.approval ? scope.start : scope.approval;
  if (r.id === 'security') {
    const days = and([...new Set([scope.approval, last])].map(showDate));
    return `A security audit report or certificate that names ${both}${places ? `, covers ${places}` : ''}, and is in force on ${days}.`;
  }
  if (r.id === 'pentest') return `A penetration test of ${scope.service}, carried out for ${scope.supplier}, that finished on or after ${showDate(addMonths(last, -RELIANCE_MONTHS))}.`;
  const period = `in force from ${showDate(scope.start)} to ${showDate(scope.end)}`;
  const adds = [places && `covers ${places}`, data && `names ${data}`].filter(Boolean);
  return fresh
    ? `A data processing agreement with ${scope.supplier} for ${scope.service} that ${and(adds)}, ${period}.`
    : `An amendment to the data processing agreement that ${and(adds)}, ${period}.`;
}

/** The message to the supplier. It is written from the open gaps only, never from anything else. */
export function supplierRequest(scope, result) {
  const open = result.requirements.filter((r) => r.status !== 'covered');
  if (!open.length) return '';
  const items = open.map((r, i) => {
    const missing = r.cells.filter((c) => ['country', 'data'].includes(c.dim) && c.status !== 'covered' && !c.blocked && !c.late).map((c) => c.reason);
    const why = r.documents.length ? [...new Set([...r.setAside.map((d) => d.reason), ...missing])] : [];
    return `${i + 1}. ${askFor(r, scope)}${why.length ? `\n   Why: ${why.join(' ')}` : ''}`;
  });
  return [
    'Hello,', '',
    `We are reviewing ${scope.service} from ${scope.supplier}. We plan to use it in ${and(scope.countries.map(sayPlace))}, with ${and(scope.dataTypes.map(lower))}, from ${showDate(scope.start)} to ${showDate(scope.end)}.`, '',
    `The documents we have do not cover this yet. Please send us:`, '',
    items.join('\n\n'), '', 'Thank you.',
  ].join('\n');
}
