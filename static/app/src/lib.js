import { invoke, requestJira } from '@forge/bridge';
import { getDocumentProxy } from 'unpdf';
import { bytesOf, MAX_BYTES, pagesFromPdf } from '@engine/pdf.js';

/** Calls the server and turns its error messages into exceptions. */
export async function call(name, payload) {
  const res = await invoke(name, payload);
  if (!res || res.ok !== true) throw new Error(res?.error || 'Grounds did not get an answer from Jira. Please try again.');
  return res.data;
}

/** Reads the text of a PDF in the browser, page by page. */
export async function readPdf(bytes) {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (e) {
    if (/password/i.test(`${e?.name} ${e?.message}`)) throw new Error('This PDF is password protected. Remove the password and add it again.');
    throw new Error('This file could not be opened as a PDF.');
  }
  const all = await pagesFromPdf(pdf);
  const pages = [];
  let size = 0;
  for (const p of all) {
    size += bytesOf(p);
    if (size > MAX_BYTES) break;
    pages.push(p);
  }
  if (!pages.length) pages.push({ page: 1, text: all[0]?.text.slice(0, MAX_BYTES / 4) || '' });
  return { pages, totalPages: all.length };
}

async function attach(issueKey, file) {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await requestJira(`/rest/api/3/issue/${issueKey}/attachments`, { method: 'POST', body: form, headers: { 'X-Atlassian-Token': 'no-check', Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Jira did not accept ${file.name} as an attachment (status ${res.status}). Check that attachments are allowed in this space.`);
  const saved = await res.json();
  return saved?.[0]?.id || null;
}

/** Adds one PDF to a case: read it, attach it to the work item, then let the server look for facts. */
export async function addPdf(current, file) {
  if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name} is larger than 15 MB.`);
  const read = await readPdf(await file.arrayBuffer());
  const attachmentId = await attach(current.issue.key, file);
  return call('addDocument', { id: current.id, name: file.name, attachmentId, ...read });
}

/* ------------------------------------------------------------------ sample */

const files = import.meta.glob('./samples/*.pdf', { query: '?inline', import: 'default', eager: true });

function sampleFile(name) {
  const data = files[`./samples/${name}.pdf`];
  const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return new File([bytes], `${name}.pdf`, { type: 'application/pdf' });
}

export const SAMPLE = {
  scope: {
    supplier: 'Larkfield Systems GmbH', service: 'Larkfield Payroll', countries: ['Germany', 'United States'],
    dataTypes: ['Employee records', 'Bank details'], approval: '2027-01-08', start: '2027-01-15', end: '2028-01-14',
  },
  first: () => ['Larkfield security audit report 2026', 'Larkfield security certificate', 'Larkfield penetration test 2026', 'Larkfield data processing agreement'].map(sampleFile),
  reply: () => ['Larkfield security certificate renewed', 'Larkfield payroll penetration test', 'Larkfield agreement amendment 1'].map(sampleFile),
};
export const hasReply = (c) => c.documents.some((d) => /renewed|amendment/i.test(d.name));
