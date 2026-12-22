import { useMemo, useState } from 'react';
import { COUNTRIES, DATA_TYPES } from '@engine/vocab.js';
import { Button } from './ui.jsx';

const today = () => new Date().toISOString().slice(0, 10);
const inOneYear = () => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); };

export default function RequestForm({ projects, existing, busy, onCancel, onSubmit }) {
  const [s, setS] = useState(existing?.scope || { supplier: '', service: '', countries: [], dataTypes: [], approval: today(), start: today(), end: inOneYear() });
  const [where, setWhere] = useState('new');
  const [projectKey, setProjectKey] = useState(projects[0]?.key || '');
  const [issueKey, setIssueKey] = useState('');
  const [find, setFind] = useState('');
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const toggle = (k, v) => setS({ ...s, [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] });
  const matches = useMemo(() => (find.trim() ? Object.entries(COUNTRIES).filter(([c, w]) => !s.countries.includes(c) && w.some((x) => x.toLowerCase().startsWith(find.trim().toLowerCase()))).map(([c]) => c).slice(0, 6) : []), [find, s.countries]);

  return (
    <main className="narrow">
      <header className="masthead"><div><h1>{existing ? 'Change the request' : 'What are you about to approve?'}</h1><p>Be exact. Every document is checked against these answers.</p></div></header>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); onSubmit({ scope: s, projectKey: where === 'new' ? projectKey : '', issueKey: where === 'new' ? '' : issueKey }); }}>
        <label>Supplier legal entity<input required maxLength={160} value={s.supplier} onChange={set('supplier')} placeholder="Full legal name, including GmbH, Inc. or Ltd" /></label>
        <label>Service being approved<input required maxLength={160} value={s.service} onChange={set('service')} placeholder="Product name as the supplier writes it" /></label>

        <fieldset>
          <legend>Countries where it will be used</legend>
          <div className="chips">{s.countries.map((c) => <button type="button" key={c} className="chip on" onClick={() => toggle('countries', c)} aria-label={`Remove ${c}`}>{c}<span aria-hidden="true">×</span></button>)}</div>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Type a country" aria-label="Find a country"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (matches[0]) { toggle('countries', matches[0]); setFind(''); } } }} />
          {!!matches.length && <div className="chips">{matches.map((c) => <button type="button" key={c} className="chip" onClick={() => { toggle('countries', c); setFind(''); }}>{c}</button>)}</div>}
        </fieldset>

        <fieldset>
          <legend>Data the supplier will handle</legend>
          <div className="chips">{Object.entries(DATA_TYPES).map(([d, x]) => <button type="button" key={d} className={`chip ${s.dataTypes.includes(d) ? 'on' : ''}`} aria-pressed={s.dataTypes.includes(d)} onClick={() => toggle('dataTypes', d)}>{d}{x.sensitive && <em>sensitive</em>}</button>)}</div>
        </fieldset>

        <div className="cols">
          <label>Approval date<input type="date" required value={s.approval} onChange={set('approval')} /></label>
          <label>Contract starts<input type="date" required value={s.start} onChange={set('start')} /></label>
          <label>Contract ends<input type="date" required value={s.end} min={s.start} onChange={set('end')} /></label>
        </div>

        {!existing && (
          <fieldset>
            <legend>Jira work item</legend>
            <label className="radio"><input type="radio" name="where" checked={where === 'new'} onChange={() => setWhere('new')} />Create a new one in
              <select value={projectKey} onChange={(e) => setProjectKey(e.target.value)} disabled={where !== 'new'} aria-label="Jira space">{projects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}</select></label>
            <label className="radio"><input type="radio" name="where" checked={where === 'old'} onChange={() => setWhere('old')} />Use an existing one
              <input value={issueKey} onChange={(e) => setIssueKey(e.target.value)} disabled={where !== 'old'} placeholder="PROC-12" aria-label="Work item key" /></label>
          </fieldset>
        )}
        <div className="row end">
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
          <button type="submit" className="btn btn-primary" disabled={busy || !s.countries.length || !s.dataTypes.length || (where === 'old' && !issueKey.trim() && !existing)}>{existing ? 'Save and check again' : 'Create case'}</button>
        </div>
      </form>
    </main>
  );
}
