import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getDocumentProxy } from 'unpdf';
import { pagesFromPdf } from '../src/engine/pdf.js';
import { createService } from '../src/service.js';

const scope = { supplier: 'Larkfield Systems GmbH', service: 'Larkfield Payroll', countries: ['Germany', 'United States'], dataTypes: ['Employee records', 'Bank details'], approval: '2027-01-08', start: '2027-01-15', end: '2028-01-14' };
const FIRST = ['Larkfield security audit report 2026', 'Larkfield security certificate', 'Larkfield penetration test 2026', 'Larkfield data processing agreement'];
const REPLY = ['Larkfield security certificate renewed', 'Larkfield payroll penetration test', 'Larkfield agreement amendment 1'];
const pagesOf = async (path) => pagesFromPdf(await getDocumentProxy(new Uint8Array(await readFile(path))));

/** An in-memory Jira and store, so the real application logic can be tested without a network. */
function world() {
  const db = new Map(); const issues = new Map(); const comments = []; const deleted = [];
  const can = { see: true, edit: true };
  const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const store = { get: async (k) => copy(db.get(k)), set: async (k, v) => { db.set(k, copy(v)); }, delete: async (k) => { db.delete(k); }, list: async (p) => [...db].filter(([k]) => k.startsWith(p)).map(([, v]) => copy(v)) };
  const jira = {
    me: async () => ({ accountId: 'u1' }), names: async (ids) => new Map(ids.map((i) => [i, 'Test Person'])), projects: async () => [{ key: 'PROC', name: 'Procurement' }],
    getIssue: async (x) => (can.see && [...issues.values()].find((i) => i.id === String(x) || i.key === x)) || null,
    visibleIssues: async (ids) => new Map(can.see ? ids.filter((i) => issues.has(i)).map((i) => [i, issues.get(i)]) : []),
    canEdit: async () => can.edit,
    createIssue: async ({ projectKey, summary, labels }) => { const i = { id: String(100 + issues.size), key: `${projectKey}-${issues.size + 1}`, summary, labels }; issues.set(i.id, i); return i; },
    comment: async (id, lines) => { comments.push({ id, text: lines.join('\n') }); },
    deleteSampleIssue: async (id) => { deleted.push(id); return issues.delete(id); },
  };
  return { db, issues, comments, deleted, can, s: createService({ store, jira }) };
}

async function add(w, id, names) {
  let c;
  for (const n of names) {
    c = await w.s.addDocument({ id, name: `${n}.pdf`, pages: await pagesOf(`static/app/src/samples/${n}.pdf`) });
    c = await w.s.confirmRest({ id, docId: c.addedId });
  }
  return c;
}

test('the whole case: gaps, a blocked approval, the reply, an approval, and a request that outgrows it', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC', sample: true });
  let c = await add(w, id, FIRST);
  assert.equal(c.result.ready, false);
  await assert.rejects(w.s.decide({ id, type: 'approved' }), /does not cover this request/);
  await assert.rejects(w.s.decide({ id, type: 'exception', note: 'ok' }), /at least 10 characters/);
  await w.s.postLetter({ id });
  assert.match(w.comments[0].text, /issued to Larkfield Systems Inc\. That is a different legal entity/);

  c = await add(w, id, REPLY);
  assert.equal(c.result.ready, true);
  c = await w.s.decide({ id, type: 'approved' });
  assert.equal(c.decision.current, true);
  assert.equal(c.decision.by, 'Test Person');
  assert.ok(c.result.requirements[0].cells[0].facts.every((f) => f.confirmedBy === 'Test Person'));
  assert.ok(![...w.db.values()].some((v) => JSON.stringify(v).includes('Test Person')), 'names of people are never stored, only account ids');
  assert.match(w.comments[1].text, /^Approved: Larkfield Systems GmbH for Larkfield Payroll\./);

  c = await w.s.saveScope({ id, scope: { ...scope, countries: [...scope.countries, 'France'] } });
  assert.equal(c.decision.current, false, 'the approval did not include France');
  assert.equal(c.result.ready, false);
  assert.equal((await w.s.bootstrap()).cases[0].decision.current, false);
});

test('taking back a confirmed fact takes back the approval', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  let c = await add(w, id, [...FIRST, ...REPLY]);
  await w.s.decide({ id, type: 'approved' });
  const d = c.documents.find((x) => x.name === 'Larkfield payroll penetration test');
  c = await w.s.reviewFact({ id, docId: d.id, factId: d.facts.find((f) => f.field === 'tested_on').id, status: 'rejected' });
  assert.equal(c.result.ready, false);
  assert.equal(c.decision.current, false);
});

test('a quotation that is not in the PDF is refused, and a real one is accepted with its page', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  const { addedId: docId } = await w.s.addDocument({ id, name: 'a.pdf', pages: [{ page: 1, text: 'Cover page' }, { page: 2, text: 'The service is delivered from offices in Portugal to all customers.' }] });
  await assert.rejects(w.s.addFact({ id, docId, field: 'country', value: 'Spain', quote: 'The service is delivered from offices in Spain' }), /not in the PDF text/);
  const c = await w.s.addFact({ id, docId, field: 'country', value: 'Portugal', quote: 'delivered from offices in Portugal' });
  const f = c.documents[0].facts.find((x) => x.manual);
  assert.equal(f.page, 2);
  assert.equal(f.status, 'confirmed');
});

test('Jira permissions decide who can see and change a case', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  w.can.edit = false;
  assert.equal((await w.s.getCase({ id })).id, id);
  await assert.rejects(w.s.saveScope({ id, scope }), /permission to edit/);
  await assert.rejects(w.s.decide({ id, type: 'rejected', note: 'long enough reason' }), /permission to edit/);
  w.can.see = false;
  await assert.rejects(w.s.getCase({ id }), /cannot see its Jira work item/);
  assert.deepEqual((await w.s.bootstrap()).cases, []);
});

test('a scan is stored for manual review and never counts', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  const c = await w.s.addDocument({ id, name: 'scanned-report.pdf', pages: await pagesOf('test/fixtures/scanned-report.pdf') });
  assert.equal(c.documents[0].readable, false);
  assert.deepEqual(c.documents[0].facts, []);
  assert.equal(c.result.ready, false);
});

test('changing the type of a document asks for a new review of its facts', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  let c = await add(w, id, [FIRST[2]]);
  assert.ok(c.documents[0].facts.every((f) => f.status === 'confirmed'));
  c = await w.s.setDocumentType({ id, docId: c.documents[0].id, type: 'audit' });
  assert.ok(c.documents[0].facts.length > 0 && c.documents[0].facts.every((f) => f.status === 'draft'));
});

test('only sample work items are deleted from Jira, and a deleted case leaves nothing in storage', async () => {
  const w = world();
  w.issues.set('7', { id: '7', key: 'PROC-7', summary: 'A real request', labels: [] });
  const real = await w.s.createCase({ scope, issueKey: 'proc-7', sample: true });
  await add(w, real.id, [FIRST[0]]);
  await w.s.deleteCase({ id: real.id });
  assert.deepEqual(w.deleted, []);
  assert.equal(w.db.size, 0);
  const sample = await w.s.createCase({ scope, projectKey: 'PROC', sample: true });
  await w.s.deleteCase({ id: sample.id });
  assert.deepEqual(w.deleted, [sample.id]);
});

test('when the request changes, the stored text is read again and new facts wait for review', async () => {
  const w = world();
  const { id } = await w.s.createCase({ scope, projectKey: 'PROC' });
  const places = ['Germany', 'France', 'Spain', 'Italy', 'Poland', 'Sweden', 'Portugal', 'Austria', 'Belgium', 'Denmark', 'Japan'];
  const pages = [{ page: 1, text: `Security audit report\n\nAudited entity: Larkfield Systems GmbH\n\nHosting locations: ${places.join(', ')}` }];
  let c = await w.s.addDocument({ id, name: 'audit report.pdf', pages });
  assert.ok(c.documents[0].skipped > 0);
  assert.ok(!c.documents[0].facts.some((f) => f.value === 'Japan'));
  c = await w.s.confirmRest({ id, docId: c.addedId });
  const before = c.documents[0].facts.length;
  c = await w.s.saveScope({ id, scope: { ...scope, countries: ['Germany', 'Japan'] } });
  const japan = c.documents[0].facts.find((f) => f.value === 'Japan');
  assert.equal(japan.status, 'draft');
  assert.equal(c.documents[0].facts.filter((f) => f.status === 'confirmed').length, before, 'reviewed facts stay as they were');
  assert.equal(new Set(c.documents[0].facts.map((f) => f.id)).size, c.documents[0].facts.length);
});
