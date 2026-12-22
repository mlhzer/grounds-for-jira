import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { getDocumentProxy } from 'unpdf';
import { pagesFromPdf } from '../src/engine/pdf.js';
import { extractFacts, parseDate, quoteIsOnPage } from '../src/engine/extract.js';
import { assess } from '../src/engine/coverage.js';

const S = new URL('../static/app/src/samples/', import.meta.url);
const F = new URL('./fixtures/', import.meta.url);
const scope = {
  supplier: 'Larkfield Systems GmbH', service: 'Larkfield Payroll', countries: ['Germany', 'United States'],
  dataTypes: ['Employee records', 'Bank details'], approval: '2027-01-08', start: '2027-01-15', end: '2028-01-14',
};
const read = async (url) => pagesFromPdf(await getDocumentProxy(new Uint8Array(readFileSync(url))));
const open = async (base, name, s = scope) => {
  const pages = await read(new URL(encodeURIComponent(name), base));
  return { pages, ...extractFacts(pages, { name, scope: s }) };
};
const values = (r, field) => r.facts.filter((f) => f.field === field).map((f) => f.value);
const confirmAll = (r, id) => ({ id, name: id, type: r.type, readable: r.readable, facts: r.facts.map((f) => ({ ...f, status: 'confirmed', confirmedBy: 'tester' })) });
const page = (text) => [{ page: 1, text: `${text}\n\nThis paragraph only makes the document long enough to be treated as readable text by the reader.` }];

test('every quote from every PDF is found word for word on its page, and every fact starts as a draft', async () => {
  let n = 0;
  for (const base of [S, F]) {
    for (const name of readdirSync(base).filter((x) => x.endsWith('.pdf'))) {
      const r = await open(base, name);
      for (const f of r.facts) {
        n += 1;
        assert.ok(quoteIsOnPage(r.pages, f.page, f.quote), `${name}: ${f.quote}`);
        assert.equal(f.status, 'draft');
      }
    }
  }
  assert.ok(n > 40);
});

test('the first sample set reads as intended and is not covered', async () => {
  const names = ['Larkfield security audit report 2026.pdf', 'Larkfield security certificate.pdf', 'Larkfield penetration test 2026.pdf', 'Larkfield data processing agreement.pdf'];
  const docs = await Promise.all(names.map((n) => open(S, n)));
  assert.deepEqual(docs.map((d) => d.type), ['audit', 'certificate', 'pentest', 'dpa']);
  assert.deepEqual(values(docs[0], 'entity'), ['Larkfield Systems Inc.']);
  assert.deepEqual(values(docs[2], 'service_excluded'), ['Larkfield Payroll']);
  assert.deepEqual(values(docs[3], 'entity'), ['Larkfield Systems GmbH']);
  const r = assess(scope, docs.map((d, i) => confirmAll(d, `doc${i}`)));
  assert.equal(r.ready, false);
  assert.deepEqual(r.requirements.map((x) => x.status), ['expired', 'gap', 'gap']);
});

test('adding the supplier reply closes every gap', async () => {
  const all = readdirSync(S).filter((x) => x.endsWith('.pdf'));
  const docs = await Promise.all(all.map((n) => open(S, n)));
  const r = assess(scope, docs.map((d, i) => confirmAll(d, all[i])));
  assert.equal(r.ready, true, JSON.stringify(r.requirements.map((x) => [x.id, x.cells.filter((c) => c.status !== 'covered').map((c) => c.reason)]), null, 1));
});

test('a PDF from another tool, supplier and layout works too', async () => {
  const s = { supplier: 'Quillfern Software Ltd', service: 'Quillfern Archive', countries: ['Ireland', 'Canada', 'Australia'], dataTypes: ['Health data'] };
  const r = await open(F, 'quillfern-assurance-report.pdf', s);
  assert.equal(r.type, 'audit');
  assert.deepEqual(values(r, 'entity'), ['Quillfern Software Ltd']);
  assert.ok(values(r, 'service').includes('Quillfern Archive'));
  assert.ok(values(r, 'service_excluded').includes('Quillfern Mobile'));
  assert.deepEqual(values(r, 'country_excluded'), ['Australia']);
  assert.deepEqual(values(r, 'period_end'), ['2026-08-31']);
  assert.ok(values(r, 'data').includes('Health data'));
  assert.deepEqual(values(r, 'data_excluded'), ['Payment card data']);
});

test('a scanned PDF is reported as unreadable and yields no facts', async () => {
  const r = await open(F, 'scanned-report.pdf');
  assert.equal(r.readable, false);
  assert.equal(r.facts.length, 0);
});

test('nothing is invented: unrelated text yields no company, service or dates', () => {
  const r = extractFacts(page('The quarterly picnic was a success and everyone enjoyed the weather in the park.'), { name: 'notes.pdf', scope });
  assert.equal(r.facts.length, 0);
});

test('the auditor and the customer are not mistaken for the supplier', () => {
  const r = extractFacts(page('This agreement is between Brightmoor Retail Ltd ("Controller") and Larkfield Systems GmbH ("Processor").\n\nIndependent auditor: Orrin & Vale LLP'), { name: 'dpa.pdf', type: 'dpa', scope });
  assert.deepEqual(values(r, 'entity'), ['Larkfield Systems GmbH']);
});

test('exclusion wording is recognised in several forms', () => {
  for (const t of ['The report covers all services except Larkfield Payroll.', 'Larkfield Payroll is out of scope.', 'This test does not cover Larkfield Payroll.', 'Exclusions: Larkfield Payroll', 'The assessment covered Larkfield Insights but not Larkfield Payroll.']) {
    const r = extractFacts(page(t), { name: 'x.pdf', type: 'audit', scope });
    assert.ok(values(r, 'service_excluded').includes('Larkfield Payroll'), t);
    assert.ok(!values(r, 'service').includes('Larkfield Payroll'), t);
  }
  const vague = extractFacts(page('The payroll module was not included in this test.'), { name: 'x.pdf', type: 'pentest', scope });
  assert.match(values(vague, 'service_excluded')[0], /payroll/);
});

test('the pronoun "us" is not read as a country, and a governing law clause is not a location', () => {
  const r = extractFacts(page('The services process data that customers send us.\n\nThis agreement is subject to the laws of Ireland and data is processed accordingly.'), { name: 'x.pdf', type: 'dpa', scope });
  assert.deepEqual(values(r, 'country'), []);
});

test('dates: written forms are read, and ambiguous numeric dates are left for a person', () => {
  assert.equal(parseDate('March 1, 2026').value, '2026-03-01');
  assert.equal(parseDate('1st September 2026').value, '2026-09-01');
  assert.equal(parseDate('31/12/2026').value, '2026-12-31');
  assert.deepEqual(parseDate('03/04/2026').options, ['2026-04-03', '2026-03-04']);
  assert.equal(parseDate('30 February 2026').value, null);
  const r = extractFacts(page('Valid until: 03/04/2027'), { name: 'certificate.pdf', type: 'certificate', scope });
  const f = r.facts.find((x) => x.field === 'valid_until');
  assert.equal(f.value, null);
  assert.equal(f.options.length, 2);
});
