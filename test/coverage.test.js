import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, assess, isTraceable, supplierRequest } from '../src/engine/coverage.js';
import { compareEntities, compareServices } from '../src/engine/vocab.js';

const scope = {
  supplier: 'Larkfield Systems GmbH', service: 'Larkfield Payroll',
  countries: ['Germany', 'United States'], dataTypes: ['Employee records', 'Bank details'],
  approval: '2027-01-08', start: '2027-01-15', end: '2028-01-14',
};

let n = 0;
const fact = (field, value, extra = {}) => ({ id: `f${++n}`, field, value, quote: `quote for ${value}`, page: 2, status: 'confirmed', confirmedBy: 'u1', confirmedAt: '2026-12-22', ...extra });
const doc = (type, facts, extra = {}) => ({ id: `${type}-${++n}`, name: `${type}.pdf`, type, readable: true, facts, ...extra });

const auditFacts = () => [fact('entity', 'Larkfield Systems GmbH'), fact('service', 'Larkfield Payroll'), fact('country', 'Germany'), fact('country', 'United States'), fact('period_end', '2026-09-30')];
const pentestFacts = () => [fact('entity', 'Larkfield Systems GmbH'), fact('service', 'Larkfield Payroll'), fact('tested_on', '2026-10-20')];
const dpaFacts = () => [fact('entity', 'Larkfield Systems GmbH'), fact('service', 'Larkfield Payroll'), fact('country', 'Germany'), fact('country', 'United States'), fact('data', 'Employee records'), fact('data', 'Bank details'), fact('valid_from', '2027-01-01'), fact('valid_until', 'open')];
const complete = () => [doc('audit', auditFacts()), doc('pentest', pentestFacts()), doc('dpa', dpaFacts())];

const cell = (r, req, dim, need) => r.requirements.find((x) => x.id === req).cells.find((c) => c.dim === dim && (!need || c.need === need));
const swap = (facts, field, ...next) => [...facts.filter((f) => f.field !== field), ...next];

test('complete, confirmed evidence is covered on every dimension', () => {
  const r = assess(scope, complete());
  assert.equal(r.ready, true, JSON.stringify(r.requirements.flatMap((x) => x.cells.filter((c) => c.status !== 'covered')), null, 1));
  const dims = new Set(r.requirements.flatMap((x) => x.cells.map((c) => c.dim)));
  assert.deepEqual([...dims].sort(), ['country', 'data', 'dates', 'entity', 'exclusions', 'service']);
});

test('no documents means a gap everywhere, never coverage', () => {
  const r = assess(scope, []);
  assert.equal(r.ready, false);
  assert.equal(r.counts.covered, 0);
});

test('1. entity: same trading name but another legal form does not count, and blocks the whole document', () => {
  const docs = complete();
  docs[0].facts = swap(auditFacts(), 'entity', fact('entity', 'Larkfield Systems Inc.'));
  const r = assess(scope, docs);
  assert.equal(cell(r, 'security', 'entity').status, 'gap');
  assert.match(cell(r, 'security', 'entity').reason, /different legal entity/);
  assert.equal(cell(r, 'security', 'country', 'Germany').status, 'gap');
  assert.equal(cell(r, 'security', 'country', 'Germany').blocked, true);
});

test('1. entity: missing legal form is ambiguous, so unverified', () => {
  const docs = complete();
  docs[0].facts = swap(auditFacts(), 'entity', fact('entity', 'Larkfield Systems'));
  assert.equal(cell(assess(scope, docs), 'security', 'entity').status, 'unverified');
});

test('1. entity: two different companies named in different places conflict; in one sentence they are a list', () => {
  const docs = complete();
  docs[0].facts = [...auditFacts(), fact('entity', 'Larkfield Systems Inc.')];
  assert.equal(cell(assess(scope, docs), 'security', 'entity').status, 'conflicting');
  docs[0].facts = swap(auditFacts(), 'entity', fact('entity', 'Larkfield Systems GmbH', { quote: 'both' }), fact('entity', 'Larkfield Systems Inc.', { quote: 'both' }));
  assert.equal(cell(assess(scope, docs), 'security', 'entity').status, 'covered');
});

test('entity names compare by legal form, not spelling', () => {
  assert.equal(compareEntities('Larkfield Systems, Inc.', 'Larkfield Systems Incorporated'), 'same');
  assert.equal(compareEntities('LARKFIELD SYSTEMS GMBH', 'Larkfield Systems GmbH'), 'same');
  assert.equal(compareEntities('Larkfield Systems Inc.', 'Larkfield Systems GmbH'), 'different-form');
  assert.equal(compareEntities('Larkfield Holdings GmbH', 'Larkfield Systems GmbH'), 'different');
});

test('2. service: another product is a gap, a partial name is ambiguous', () => {
  const docs = complete();
  docs[1].facts = swap(pentestFacts(), 'service', fact('service', 'Larkfield Insights'));
  assert.equal(cell(assess(scope, docs), 'pentest', 'service').status, 'gap');
  docs[1].facts = swap(pentestFacts(), 'service', fact('service', 'Payroll'));
  assert.equal(cell(assess(scope, docs), 'pentest', 'service').status, 'unverified');
  assert.equal(compareServices('All services', 'Larkfield Payroll'), 'all');
});

test('3. countries: a jurisdiction covers its members, an unnamed country is a gap', () => {
  const docs = complete();
  docs[0].facts = swap(auditFacts(), 'country', fact('country', 'European Union'));
  const r = assess(scope, docs);
  assert.equal(cell(r, 'security', 'country', 'Germany').status, 'covered');
  assert.equal(cell(r, 'security', 'country', 'United States').status, 'gap');
});

test('4. data: "personal data" covers ordinary records but never bank or health data', () => {
  const docs = complete();
  docs[2].facts = swap(dpaFacts(), 'data', fact('data', 'Personal data (general)'));
  const r = assess({ ...scope, dataTypes: ['Employee records', 'Bank details', 'Health data'] }, docs);
  assert.equal(cell(r, 'dpa', 'data', 'Employee records').status, 'covered');
  assert.equal(cell(r, 'dpa', 'data', 'Bank details').status, 'gap');
  assert.match(cell(r, 'dpa', 'data', 'Bank details').reason, /sensitive/i);
  assert.equal(cell(r, 'dpa', 'data', 'Health data').status, 'gap');
});

test('5. dates: an audit older than 12 months is expired', () => {
  const docs = complete();
  docs[0].facts = swap(auditFacts(), 'period_end', fact('period_end', '2025-12-31'));
  const r = assess(scope, docs);
  assert.equal(cell(r, 'security', 'dates').status, 'expired');
  assert.equal(cell(r, 'security', 'country', 'Germany').status, 'expired');
});

test('5. dates: an agreement ending before the contract is a gap; a later start is a gap', () => {
  const docs = complete();
  docs[2].facts = swap(dpaFacts(), 'valid_until', fact('valid_until', '2027-06-30'));
  assert.equal(cell(assess(scope, docs), 'dpa', 'dates').status, 'gap');
  docs[2].facts = swap(dpaFacts(), 'valid_from', fact('valid_from', '2027-03-01'));
  assert.equal(cell(assess(scope, docs), 'dpa', 'dates').status, 'gap');
});

test('5. dates: a missing or contradictory date is never coverage', () => {
  const docs = complete();
  docs[2].facts = dpaFacts().filter((f) => f.field !== 'valid_until');
  assert.equal(cell(assess(scope, docs), 'dpa', 'dates').status, 'unverified');
  docs[2].facts = [...dpaFacts(), fact('valid_until', '2027-12-31')];
  assert.equal(cell(assess(scope, docs), 'dpa', 'dates').status, 'conflicting');
});

test('5. dates: evidence that lapses during the contract is reported as a renewal', () => {
  const r = assess(scope, complete());
  assert.deepEqual(r.renewals.map((x) => [x.id, x.until]), [['security', '2027-09-30'], ['pentest', '2027-10-20']]);
  assert.equal(addMonths('2027-08-31', 6), '2028-02-29');
});

test('6. exclusions: an explicit exclusion beats a general inclusion in the same document', () => {
  const docs = complete();
  docs[1].facts = swap(pentestFacts(), 'service', fact('service', 'All services'), fact('service_excluded', 'Larkfield Payroll'));
  const r = assess(scope, docs);
  assert.equal(cell(r, 'pentest', 'service').status, 'gap');
  assert.match(cell(r, 'pentest', 'service').reason, /explicitly excludes Larkfield Payroll, despite/);
  assert.equal(cell(r, 'pentest', 'exclusions').status, 'gap');
});

test('6. exclusions: they also beat a general inclusion made in another document', () => {
  const docs = [
    doc('certificate', [fact('entity', 'Larkfield Systems GmbH'), fact('service', 'All services'), fact('country', 'Worldwide'), fact('valid_from', '2026-01-01'), fact('valid_until', '2028-12-31')]),
    doc('audit', swap(auditFacts(), 'service', fact('service', 'Larkfield Insights'), fact('service_excluded', 'Larkfield Payroll'))),
    ...complete().slice(1),
  ];
  assert.equal(cell(assess(scope, docs), 'security', 'service').status, 'gap');
});

test('6. exclusions: country and data exclusions apply, including by region', () => {
  const docs = complete();
  docs[2].facts = [...swap(dpaFacts(), 'country', fact('country', 'Worldwide')), fact('country_excluded', 'United States'), fact('data_excluded', 'Health data')];
  const r = assess(scope, docs);
  assert.equal(cell(r, 'dpa', 'country', 'United States').status, 'gap');
  assert.equal(cell(r, 'dpa', 'country', 'Germany').status, 'covered');
  assert.equal(cell(r, 'dpa', 'data', 'Bank details').status, 'covered');
});

test('6. exclusions: naming the same service as both covered and excluded is a conflict', () => {
  const docs = complete();
  docs[1].facts = [...pentestFacts(), fact('service_excluded', 'Larkfield Payroll')];
  assert.equal(cell(assess(scope, docs), 'pentest', 'service').status, 'conflicting');
});

test('6. exclusions: an unreviewed or vague exclusion blocks coverage until it is resolved', () => {
  const docs = complete();
  docs[1].facts = [...pentestFacts(), fact('service_excluded', 'Larkfield Payroll', { status: 'draft' })];
  let r = assess(scope, docs);
  assert.equal(cell(r, 'pentest', 'service').status, 'unverified');
  assert.equal(cell(r, 'pentest', 'exclusions').status, 'unverified');
  docs[1].facts = [...pentestFacts(), fact('service_excluded', 'payroll module')];
  r = assess(scope, docs);
  assert.equal(cell(r, 'pentest', 'service').status, 'unverified');
  docs[1].facts = [...pentestFacts(), fact('service_excluded', 'Larkfield Payroll', { status: 'rejected' })];
  assert.equal(cell(assess(scope, docs), 'pentest', 'service').status, 'covered');
});

test('silence about exclusions is reported but never counted as coverage', () => {
  const r = assess(scope, complete());
  assert.equal(cell(r, 'pentest', 'exclusions').status, 'none-stated');
  assert.equal(r.counts.covered, r.requirements.flatMap((x) => x.cells).filter((c) => c.status === 'covered').length);
});

test('several documents cover one requirement together, by scope and by time', () => {
  const eu = doc('audit', swap(auditFacts(), 'country', fact('country', 'Germany')));
  const us = doc('certificate', [fact('entity', 'Larkfield Systems GmbH'), fact('service', 'Larkfield Payroll'), fact('country', 'United States'), fact('valid_from', '2026-01-01'), fact('valid_until', '2028-12-31')]);
  let r = assess(scope, [eu, us, ...complete().slice(1)]);
  assert.equal(r.ready, true);
  const first = doc('dpa', swap(dpaFacts(), 'valid_until', fact('valid_until', '2027-06-30')));
  const second = doc('dpa', [...swap(dpaFacts(), 'valid_from', fact('valid_from', '2027-07-01'))]);
  r = assess(scope, [...complete().slice(0, 2), first, second]);
  assert.equal(cell(r, 'dpa', 'dates').status, 'covered');
  second.facts = swap(dpaFacts(), 'valid_from', fact('valid_from', '2027-07-15'));
  assert.equal(cell(assess(scope, [...complete().slice(0, 2), first, second]), 'dpa', 'dates').status, 'gap');
});

test('coverage from the wrong company cannot be borrowed by another document', () => {
  const right = doc('audit', auditFacts().filter((f) => f.value !== 'United States'));
  const wrong = doc('audit', swap(auditFacts(), 'entity', fact('entity', 'Larkfield Systems Inc.')));
  assert.equal(cell(assess(scope, [right, wrong, ...complete().slice(1)]), 'security', 'country', 'United States').status, 'gap');
});

test('unconfirmed, rejected or untraceable facts never cover anything', () => {
  for (const change of [{ status: 'draft' }, { status: 'rejected' }, { quote: '' }, { page: null }]) {
    const docs = complete().map((d) => ({ ...d, facts: d.facts.map((f) => ({ ...f, ...change })) }));
    const r = assess(scope, docs);
    assert.equal(r.counts.covered, 0, JSON.stringify(change));
    assert.equal(r.ready, false);
  }
});

test('a scanned document is flagged for manual review and does not count', () => {
  const docs = complete();
  docs[1] = doc('pentest', [], { readable: false });
  const c = cell(assess(scope, docs), 'pentest', 'entity');
  assert.equal(c.status, 'unverified');
  assert.match(c.reason, /manual review/);
});

test('every covered result has a reason and a confirmed fact with quote and page', () => {
  for (const c of assess(scope, complete()).requirements.flatMap((r) => r.cells).filter((x) => x.status === 'covered')) {
    assert.ok(c.reason);
    assert.ok(c.facts.length > 0);
    assert.ok(c.facts.every((f) => f.confirmed && f.quote && f.page >= 1));
  }
  assert.equal(isTraceable(fact('entity', 'x')), true);
});

test('an incomplete request is refused, and the supplier letter lists only real gaps', () => {
  assert.equal(assess({ ...scope, countries: [] }, complete()).ready, false);
  assert.equal(supplierRequest(scope, assess(scope, complete())), '');
  const docs = complete();
  docs[1].facts = [...pentestFacts().filter((f) => f.field !== 'service'), fact('service_excluded', 'Larkfield Payroll')];
  const letter = supplierRequest(scope, assess(scope, docs));
  assert.match(letter, /1\. A penetration test of Larkfield Payroll, carried out for Larkfield Systems GmbH, that finished on or after 15 January 2026\./);
  assert.doesNotMatch(letter, /audit report or certificate|data processing agreement/);
});

test('a document that does not count is listed with its reason and quotation, never ignored silently', () => {
  const docs = complete();
  const other = doc('audit', swap(auditFacts(), 'entity', fact('entity', 'Larkfield Systems Inc.')), { name: 'inc.pdf' });
  const r = assess(scope, [other, ...docs]).requirements[0];
  assert.equal(r.status, 'covered');
  assert.equal(r.setAside.length, 1);
  assert.equal(r.setAside[0].reason, 'inc.pdf is issued to Larkfield Systems Inc. That is a different legal entity from Larkfield Systems GmbH.');
  assert.equal(r.setAside[0].facts[0].value, 'Larkfield Systems Inc.');
});

test('the letter asks only for what is missing when the agreement itself is fine', () => {
  const docs = complete();
  docs[2].facts = docs[2].facts.filter((f) => f.value !== 'United States' && f.value !== 'Bank details');
  const letter = supplierRequest(scope, assess(scope, docs));
  assert.match(letter, /An amendment to the data processing agreement that covers the United States and names bank details/);
});

test('coverage is traced to the document in force, not to an expired one that says the same', () => {
  const docs = complete();
  const old = doc('certificate', [...auditFacts().filter((f) => f.field !== 'period_end'), fact('valid_from', '2023-01-01'), fact('valid_until', '2026-01-01')], { name: 'old.pdf' });
  const r = assess(scope, [old, ...docs]);
  for (const c of r.requirements[0].cells) assert.ok(c.facts.every((f) => f.docName === 'audit.pdf'), `${c.dim} is proven by ${c.facts.map((f) => f.docName)}`);
  assert.equal(r.requirements[0].setAside[0].docName, 'old.pdf');
});
