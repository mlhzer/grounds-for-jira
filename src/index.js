/** Forge entry point: connects the application logic to Forge storage and to Jira. */
// Named imports only: in an ES module, Forge's bundler passes the default import of these packages as the whole package.
import { makeResolver } from '@forge/resolver';
import { asUser, route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { createService, UserError } from './service.js';

const store = {
  get: (key) => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
  delete: (key) => kvs.delete(key),
  async list(prefix) {
    const out = [];
    let cursor;
    do {
      let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(50);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results.map((r) => r.value));
      cursor = page.nextCursor;
    } while (cursor && out.length < 500);
    return out;
  },
};

/** Every Jira call runs as the signed-in user, so Jira's own permissions apply. */
async function call(path, options = {}) {
  const res = await asUser().requestJira(path, {
    ...options,
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

const reason = (r, fallback) => {
  const d = r.data || {};
  return [...(d.errorMessages || []), ...Object.values(d.errors || {})].filter(Boolean).join(' ') || `${fallback} (Jira answered ${r.status}).`;
};

const doc = (lines) => ({ type: 'doc', version: 1, content: lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const toIssue = (i) => ({ id: String(i.id), key: i.key, summary: i.fields?.summary || '', status: i.fields?.status?.name || '', labels: i.fields?.labels || [] });

const jira = {
  async me() {
    const r = await call(route`/rest/api/3/myself`);
    if (!r.ok) throw new UserError(reason(r, 'Could not read your Jira profile'));
    return { accountId: r.data.accountId };
  },
  async names(ids) {
    const out = new Map();
    await Promise.all(ids.slice(0, 40).map(async (id) => {
      const r = await call(route`/rest/api/3/user?accountId=${id}`);
      if (r.ok) out.set(id, r.data.displayName);
    }));
    return out;
  },
  async projects() {
    const r = await call(route`/rest/api/3/project/search?action=create&orderBy=name&maxResults=100`);
    return r.ok ? r.data.values.map((p) => ({ key: p.key, name: p.name })) : [];
  },
  async getIssue(idOrKey) {
    const r = await call(route`/rest/api/3/issue/${idOrKey}?fields=summary,status,labels`);
    if (r.ok) return toIssue(r.data);
    if ([400, 401, 403, 404].includes(r.status)) return null;
    throw new UserError(reason(r, 'Could not read the work item'));
  },
  async visibleIssues(ids) {
    const seen = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const r = await call(route`/rest/api/3/issue/bulkfetch`, { method: 'POST', body: { issueIdsOrKeys: ids.slice(i, i + 100), fields: ['summary', 'status', 'labels'] } });
      if (r.ok) for (const x of r.data.issues || []) seen.set(String(x.id), toIssue(x));
    }
    return seen;
  },
  async canEdit(id) {
    const r = await call(route`/rest/api/3/mypermissions?issueId=${id}&permissions=EDIT_ISSUES`);
    return !!(r.ok && r.data.permissions?.EDIT_ISSUES?.havePermission);
  },
  async createIssue({ projectKey, summary, lines, labels }) {
    const types = await call(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
    if (!types.ok) throw new UserError(reason(types, 'Could not read the work types of that space'));
    const usable = (types.data.issueTypes || types.data.values || []).filter((t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
    const order = ['Task', 'Story', 'Request'];
    usable.sort((a, b) => ((order.indexOf(a.name) + 1) || 9) - ((order.indexOf(b.name) + 1) || 9));
    if (!usable.length) throw new UserError('That space has no work type Grounds can use. Choose another space.');
    let last;
    for (const type of usable.slice(0, 4)) {
      const fields = { project: { key: projectKey }, issuetype: { id: type.id }, summary, description: doc(lines) };
      last = await call(route`/rest/api/3/issue`, { method: 'POST', body: { fields: labels.length ? { ...fields, labels } : fields } });
      // Some spaces hide the label field. The work item matters more than the label.
      if (!last.ok && last.data?.errors?.labels) last = await call(route`/rest/api/3/issue`, { method: 'POST', body: { fields } });
      if (last.ok) return { id: String(last.data.id), key: last.data.key, summary, status: '', labels };
    }
    throw new UserError(`Jira could not create the work item. ${reason(last, '')} Try another space.`);
  },
  async comment(id, lines) {
    const r = await call(route`/rest/api/3/issue/${id}/comment`, { method: 'POST', body: { body: doc(lines) } });
    if (!r.ok) throw new UserError(reason(r, 'Could not add the comment to the work item'));
  },
  async deleteSampleIssue(id, label) {
    const issue = await jira.getIssue(id);
    if (!issue || !(issue.labels.includes(label) || issue.summary.startsWith('[Sample] '))) return false;
    return (await call(route`/rest/api/3/issue/${id}`, { method: 'DELETE' })).ok;
  },
};

const service = createService({ store, jira });

const guarded = (name, fn) => async ({ payload }) => {
  try {
    return { ok: true, data: await fn(payload || {}) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error(`${name} failed`, e?.stack || e);
    return { ok: false, error: 'Something went wrong in Grounds. Please try again.' };
  }
};

export const handler = makeResolver(Object.fromEntries(Object.entries(service).map(([name, fn]) => [name, guarded(name, fn)])));
