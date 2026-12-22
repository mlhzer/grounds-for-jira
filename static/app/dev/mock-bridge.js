/**
 * Stand-in for @forge/bridge, used only by `npm run dev` and the local UI checks.
 * It runs the real application logic from src/service.js against an in-memory Jira.
 */
import { createService, UserError } from '../../../src/service.js';

const db = new Map();
const issues = new Map();
let n = 0;
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const store = {
  get: async (k) => copy(db.get(k)),
  set: async (k, v) => { db.set(k, copy(v)); },
  delete: async (k) => { db.delete(k); },
  list: async (p) => [...db].filter(([k]) => k.startsWith(p)).map(([, v]) => copy(v)),
};
const jira = {
  me: async () => ({ accountId: 'u1' }),
  names: async (ids) => new Map(ids.map((i) => [i, 'Local Tester'])),
  projects: async () => [{ key: 'PROC', name: 'Procurement' }, { key: 'LEGAL', name: 'Legal' }],
  getIssue: async (x) => [...issues.values()].find((i) => i.id === String(x) || i.key === x) || null,
  visibleIssues: async (ids) => new Map(ids.filter((i) => issues.has(i)).map((i) => [i, issues.get(i)])),
  canEdit: async () => true,
  createIssue: async ({ projectKey, summary, labels }) => { n += 1; const i = { id: String(10000 + n), key: `${projectKey}-${n}`, summary, labels, status: 'To Do' }; issues.set(i.id, i); return i; },
  comment: async (id, lines) => { (window.__comments ||= []).push({ id, lines }); },
  deleteSampleIssue: async (id) => issues.delete(String(id)),
};
const service = createService({ store, jira });
window.__db = db;

export const invoke = async (name, payload) => {
  await new Promise((r) => setTimeout(r, 60));
  try { return { ok: true, data: copy(await service[name](copy(payload) || {})) }; } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return { ok: false, error: e.message };
  }
};
export const requestJira = async (path, init) => {
  if (/attachments$/.test(path)) return new Response(JSON.stringify([{ id: String(900 + (n += 1)), filename: init.body.get('file').name }]), { status: 200 });
  return new Response('{}', { status: 404 });
};
export const view = { theme: { enable: async () => {} }, getContext: async () => ({ siteUrl: 'https://example.atlassian.net', extension: {} }) };
export const router = { open: async (u) => window.open(u, '_blank'), navigate: async () => {} };
