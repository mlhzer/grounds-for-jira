/**
 * Application logic, independent of Forge. `store` is a key-value store and `jira` talks to Jira as
 * the signed-in user, so every case is only visible to people who can see its Jira work item.
 * The verdict is always recalculated here. Nothing the browser says about coverage is trusted.
 */
import { assess, DOC_TYPES, showDate, supplierRequest, validateScope } from './engine/coverage.js';
import { extractFacts, FIELDS, quoteIsOnPage, tidy } from './engine/extract.js';
import { bytesOf, MAX_BYTES } from './engine/pdf.js';
import { COUNTRIES, DATA_TYPES } from './engine/vocab.js';

export const SAMPLE_LABEL = 'grounds-sample';
const caseKey = (id) => `case:${id}`;
const textKey = (id, docId) => `text:${id}:${docId}`;

export class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };
const has = (obj, key) => Object.hasOwn(obj, String(key));

const cleanScope = (s = {}) => ({
  supplier: tidy(s.supplier).slice(0, 160),
  service: tidy(s.service).slice(0, 160),
  countries: [...new Set((s.countries || []).filter((c) => has(COUNTRIES, c)))],
  dataTypes: [...new Set((s.dataTypes || []).filter((d) => has(DATA_TYPES, d)))],
  approval: s.approval || '', start: s.start || '', end: s.end || '',
});

/** What was decided, and for exactly which request. */
const sameScope = (a, b) => JSON.stringify(cleanScope(a)) === JSON.stringify(cleanScope(b));

export function createService({ store, jira, now = () => new Date().toISOString() }) {
  const present = (c, issue) => {
    const result = assess(c.scope, c.documents);
    const decision = c.decision && { ...c.decision, current: sameScope(c.decision.scope, c.scope) && (c.decision.type !== 'approved' || result.ready) };
    return { ...c, issue: issue || { id: c.id, key: c.issueKey }, result, decision, letter: result.errors?.length ? '' : supplierRequest(c.scope, result) };
  };

  async function load(id, { edit = false } = {}) {
    const key = String(id || '');
    const [c, issue, editable] = key ? await Promise.all([store.get(caseKey(key)), jira.getIssue(key), edit ? jira.canEdit(key) : false]) : [];
    if (!c || !issue) fail('This case does not exist, or you cannot see its Jira work item.');
    if (edit && !editable) fail(`You need permission to edit ${issue.key} to change this case.`);
    return { c, issue };
  }

  async function save(c, issue) {
    c.updatedAt = now();
    if (bytesOf(c) > 230000) fail('This case is full. Remove a document before you add more.');
    const [shown] = await Promise.all([show(c, issue), store.set(caseKey(c.id), c)]);
    return shown;
  }

  /** Only account ids are stored. Names are looked up in Jira each time a case is shown. */
  async function show(c, issue) {
    const ids = new Set([c.decision?.byId, ...c.documents.flatMap((d) => d.facts.map((f) => f.confirmedById))].filter(Boolean));
    const names = ids.size ? await jira.names([...ids]) : new Map();
    const name = (id) => (id ? names.get(id) || 'a former user' : null);
    const documents = c.documents.map((d) => ({ ...d, facts: d.facts.map((f) => ({ ...f, confirmedBy: name(f.confirmedById) })) }));
    return present({ ...c, documents, decision: c.decision && { ...c.decision, by: name(c.decision.byId) } }, issue);
  }

  /** A changed request can make other passages matter. New facts are drafts, reviewed facts stay as they are. */
  async function lookAgain(c, doc) {
    const pages = doc.readable && (await store.get(textKey(c.id, doc.id)));
    if (!pages) return;
    const found = extractFacts(pages, { name: doc.name, type: doc.type, scope: c.scope });
    const same = (a, b) => a.field === b.field && (a.value === b.value || String(a.options || '') === String(b.options || '-'));
    const fresh = found.facts.filter((f) => !doc.facts.some((x) => same(x, f)));
    doc.facts.push(...fresh.map((f, i) => ({ ...f, id: `n${Date.now().toString(36)}${i}` })));
    doc.skipped = found.skipped || 0;
  }

  const findDoc = (c, docId) => c.documents.find((d) => d.id === docId) || fail('That document is no longer part of this case.');

  async function stamp(fact, status, me = null) {
    me ||= await jira.me();
    return { ...fact, status, confirmedById: status === 'confirmed' ? me.accountId : null, confirmedAt: status === 'confirmed' ? now() : null };
  }

  return {
    async bootstrap() {
      const [all, projects] = await Promise.all([store.list('case:'), jira.projects()]);
      const visible = await jira.visibleIssues(all.map((c) => c.id));
      const cases = all.filter((c) => visible.has(String(c.id))).map((c) => {
        const p = present(c, visible.get(String(c.id)));
        return { id: c.id, issue: p.issue, scope: c.scope, sample: !!c.sample, updatedAt: c.updatedAt, documents: c.documents.length, ready: p.result.ready, counts: p.result.counts, headline: p.result.headline, summary: p.result.summary, renewals: p.result.renewals, decision: p.decision };
      });
      cases.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      return { cases, projects };
    },

    async getCase({ id }) {
      const { c, issue } = await load(id);
      return show(c, issue);
    },

    async createCase({ scope, projectKey, issueKey, sample = false }) {
      const s = cleanScope(scope);
      const errors = validateScope(s);
      if (errors.length) fail(errors.join(' '));
      let issue;
      if (tidy(issueKey)) {
        issue = await jira.getIssue(tidy(issueKey).toUpperCase());
        if (!issue) fail(`Work item ${tidy(issueKey)} was not found, or you cannot see it.`);
        if (!(await jira.canEdit(issue.id))) fail(`You need permission to edit ${issue.key}.`);
        if (await store.get(caseKey(issue.id))) fail(`${issue.key} already has a case.`);
      } else {
        if (!projectKey) fail('Choose a Jira space for the work item.');
        issue = await jira.createIssue({
          projectKey,
          summary: `${sample ? '[Sample] ' : ''}Approve ${s.supplier} for ${s.service}`,
          lines: [`Planned use: ${s.dataTypes.join(', ')} in ${s.countries.join(', ')}.`, `Contract: ${showDate(s.start)} to ${showDate(s.end)}. Approval date: ${showDate(s.approval)}.`, ...(sample ? ['Sample data created by Grounds. Every company in it is invented.'] : [])],
          labels: sample ? [SAMPLE_LABEL] : [],
        });
      }
      return save({ id: String(issue.id), issueKey: issue.key, scope: s, documents: [], decision: null, sample: !!sample && !tidy(issueKey), createdAt: now() }, issue);
    },

    async saveScope({ id, scope }) {
      const { c, issue } = await load(id, { edit: true });
      const s = cleanScope(scope);
      const errors = validateScope(s);
      if (errors.length) fail(errors.join(' '));
      c.scope = s;
      await Promise.all(c.documents.map((d) => lookAgain(c, d)));
      return save(c, issue);
    },

    /** Receives the page text of a PDF. Facts are found here, never accepted from the browser. */
    async addDocument({ id, name, pages, attachmentId, totalPages }) {
      const { c, issue } = await load(id, { edit: true });
      if (!Array.isArray(pages) || !pages.length) fail('The PDF has no pages.');
      const clean = pages.map((p, i) => ({ page: Number(p.page) || i + 1, text: String(p.text || '') }));
      if (bytesOf(clean) > MAX_BYTES + 20000) fail('This PDF contains too much text to read in one go.');
      if (c.documents.length >= 20) fail('A case can hold up to 20 documents.');
      const docName = tidy(name).slice(0, 140) || 'Document';
      const found = extractFacts(clean, { name: docName, scope: c.scope });
      const doc = {
        id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: docName.replace(/\.pdf$/i, ''), type: found.type, readable: found.readable, pages: clean.length, totalPages: Number(totalPages) || clean.length,
        attachmentId: attachmentId ? String(attachmentId) : null, addedAt: now(), facts: found.facts, skipped: found.skipped || 0,
      };
      c.documents.push(doc);
      if (bytesOf(c) > 230000) fail('This case is full. Remove a document before you add more.');
      await store.set(textKey(c.id, doc.id), clean);
      return { ...(await save(c, issue)), addedId: doc.id };
    },

    async setDocumentType({ id, docId, type }) {
      const { c, issue } = await load(id, { edit: true });
      const doc = findDoc(c, docId);
      if (!has(DOC_TYPES, type)) fail('Unknown document type.');
      // Dates are read differently per type, so facts are found again and must be reviewed again.
      const pages = await store.get(textKey(c.id, docId));
      doc.type = type;
      if (pages && doc.readable) { const found = extractFacts(pages, { name: doc.name, type, scope: c.scope }); doc.facts = found.facts; doc.skipped = found.skipped || 0; }
      return save(c, issue);
    },

    async reviewFact({ id, docId, factId, status, value }) {
      const { c, issue } = await load(id, { edit: true });
      const doc = findDoc(c, docId);
      const i = doc.facts.findIndex((f) => f.id === factId);
      if (i < 0) fail('That fact no longer exists.');
      if (!['confirmed', 'rejected', 'draft'].includes(status)) fail('Unknown review status.');
      const fact = { ...doc.facts[i] };
      if (fact.options && status === 'confirmed') {
        if (!fact.options.includes(value)) fail('Choose which of the two dates is meant.');
        fact.value = value;
      }
      if (status === 'confirmed') {
        const pages = await store.get(textKey(c.id, docId));
        if (!pages || !quoteIsOnPage(pages, fact.page, fact.quote)) fail('The quotation could not be found in the PDF text, so it cannot be confirmed.');
      }
      doc.facts[i] = await stamp(fact, status);
      return save(c, issue);
    },

    /** Confirms every remaining draft in one document. Unclear dates are left for a person to choose. */
    async confirmRest({ id, docId }) {
      const { c, issue } = await load(id, { edit: true });
      const doc = findDoc(c, docId);
      const [pages, me] = await Promise.all([store.get(textKey(c.id, docId)), jira.me()]);
      doc.facts = await Promise.all(doc.facts.map((f) => (f.status === 'draft' && f.value && pages && quoteIsOnPage(pages, f.page, f.quote) ? stamp(f, 'confirmed', me) : f)));
      return save(c, issue);
    },

    /** A fact added by hand still needs a quotation that exists word for word in the PDF. */
    async addFact({ id, docId, field, value, quote }) {
      const { c, issue } = await load(id, { edit: true });
      const doc = findDoc(c, docId);
      if (!has(FIELDS, field)) fail('Choose what kind of fact this is.');
      const v = tidy(value).slice(0, 160);
      const q = tidy(quote).slice(0, 600);
      if (!v) fail('Enter the value.');
      if (/^(period_end|tested_on|valid_)/.test(field) && !/^\d{4}-\d{2}-\d{2}$/.test(v) && !(field === 'valid_until' && v === 'open')) fail('Enter a valid date.');
      if (field.startsWith('country') && !has(COUNTRIES, v) && !['European Union', 'European Economic Area', 'Worldwide'].includes(v)) fail('Choose a country from the list.');
      if (field.startsWith('data') && !has(DATA_TYPES, v)) fail('Choose a data category from the list.');
      const pages = (await store.get(textKey(c.id, docId))) || [];
      const page = q.length >= 8 && pages.find((p) => quoteIsOnPage(pages, p.page, q));
      if (!page) fail('That quotation is not in the PDF text. Copy it exactly as it appears.');
      doc.facts.push(await stamp({ id: `m${Date.now().toString(36)}`, field, value: v, quote: q, page: page.page, manual: true }, 'confirmed'));
      return save(c, issue);
    },

    async removeDocument({ id, docId }) {
      const { c, issue } = await load(id, { edit: true });
      c.documents = c.documents.filter((d) => d.id !== docId);
      await store.delete(textKey(c.id, docId));
      return save(c, issue);
    },

    async decide({ id, type, note }) {
      const { c, issue } = await load(id, { edit: true });
      const result = assess(c.scope, c.documents);
      const why = tidy(note).slice(0, 600);
      if (!['approved', 'exception', 'rejected'].includes(type)) fail('Unknown decision.');
      if (type === 'approved' && !result.ready) fail('The evidence does not cover this request, so it cannot be approved without an exception.');
      if (type !== 'approved' && why.length < 10) fail('Write a short reason, at least 10 characters.');
      const me = await jira.me();
      c.decision = { type, note: why, byId: me.accountId, at: now(), scope: c.scope, summary: result.summary, renewals: result.renewals };
      const s = c.scope;
      const verb = { approved: 'Approved', exception: 'Approved with an exception', rejected: 'Not approved' }[type];
      await jira.comment(c.id, [
        `${verb}: ${s.supplier} for ${s.service}.`,
        `For: ${s.dataTypes.join(', ')}, in ${s.countries.join(', ')}, from ${showDate(s.start)} to ${showDate(s.end)}.`,
        `Evidence: ${result.summary}`,
        ...(why ? [`Reason: ${why}`] : []),
        ...(type === 'rejected' ? [] : result.renewals.map((r) => `Renew before ${showDate(r.until)}: ${r.name}.`)),
        'Recorded with Grounds.',
      ]);
      return save(c, issue);
    },

    async postLetter({ id }) {
      const { c, issue } = await load(id, { edit: true });
      const letter = supplierRequest(c.scope, assess(c.scope, c.documents));
      if (!letter) fail('There are no open gaps to ask about.');
      await jira.comment(c.id, letter.split('\n').filter((l) => l.trim()));
      return show(c, issue);
    },

    async deleteCase({ id }) {
      const { c } = await load(id, { edit: true });
      await Promise.all(c.documents.map((d) => store.delete(textKey(c.id, d.id))));
      await store.delete(caseKey(c.id));
      // Only work items that Grounds created as sample data are ever deleted from Jira.
      let issueDeleted = false;
      if (c.sample) issueDeleted = await jira.deleteSampleIssue(c.id, SAMPLE_LABEL);
      return { deleted: true, issueDeleted, sample: !!c.sample, issueKey: c.issueKey };
    },
  };
}

