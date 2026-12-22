import { useEffect, useState } from 'react';
import { showDate } from '@engine/coverage.js';
import { Button, joined, Status } from './ui.jsx';

const ORDER = ['gap', 'expired', 'conflicting', 'unverified', 'covered'];

/** One square per check, worst first: a case at a glance. */
const Strip = ({ counts }) => (
  <span className="strip" role="img" aria-label={ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`).join(', ')}>
    {ORDER.flatMap((s) => Array.from({ length: counts[s] || 0 }, (_, i) => <i key={s + i} className={`sq s-${s}`} />))}
  </span>
);

export default function Home({ data, busy, onOpen, onNew, onSample, onRetry }) {
  const [space, setSpace] = useState('');
  const projects = data?.projects || [];
  useEffect(() => { if (!space && projects.length) setSpace(projects[0].key); }, [projects, space]);

  const sample = (
    <div className="sample">
      <label htmlFor="space">Jira space for the sample</label>
      <div className="row">
        <select id="space" value={space} onChange={(e) => setSpace(e.target.value)} disabled={!projects.length}>
          {projects.length ? projects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>) : <option value="">No space where you can create work items</option>}
        </select>
        <Button kind={data?.cases.length ? 'default' : 'primary'} busy={busy} disabled={!space} onClick={() => onSample(space)}>Load sample case</Button>
      </div>
    </div>
  );

  return (
    <main>
      <header className="masthead">
        <div>
          <h1>Approved. For what?</h1>
          <p>Grounds checks whether a supplier's documents cover what you are about to approve: the right company, service, countries, data and dates.</p>
        </div>
        {!!data?.cases.length && <Button kind="primary" icon="add" onClick={onNew} disabled={busy}>New request</Button>}
      </header>

      {!data && !busy && <section className="card empty"><p>The cases could not be loaded.</p><Button onClick={onRetry}>Try again</Button></section>}

      {data && !data.cases.length && (
        <section className="card empty">
          <h2>See it work on a sample</h2>
          <p>The sample creates one Jira work item with four PDFs from an invented supplier. All four documents are there, so a checklist would pass them. Grounds reads what they say.</p>
          {sample}
          <p className="or">Or <button type="button" className="link" onClick={onNew}>start with your own request</button>.</p>
        </section>
      )}

      {!!data?.cases.length && (
        <>
          <section className="card list">
            <table>
              <thead><tr><th scope="col">Request</th><th scope="col">Work item</th><th scope="col">Evidence</th><th scope="col">Checks</th><th scope="col">Decision</th></tr></thead>
              <tbody>
                {data.cases.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button type="button" className="link strong" onClick={() => onOpen(c.id)}>{c.scope.service}</button>
                      <div className="sub">{c.scope.supplier} · {joined(c.scope.countries)}</div>
                    </td>
                    <td>{c.issue.key}{c.sample && <span className="tag">Sample</span>}</td>
                    <td><Status status={c.ready ? 'covered' : c.documents ? ORDER.find((s) => c.counts[s]) : 'gap'}>{c.headline}</Status></td>
                    <td><Strip counts={c.counts} /></td>
                    <td><Decision c={c} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {!data.cases.some((c) => c.sample) && sample}
        </>
      )}
    </main>
  );
}

function Decision({ c }) {
  const d = c.decision;
  if (!d) return <span className="sub">Open</span>;
  if (!d.current) return <span className="warn">No longer matches the approval</span>;
  const label = { approved: 'Approved', exception: 'Approved with an exception', rejected: 'Not approved' }[d.type];
  const next = d.type !== 'rejected' && d.renewals?.[0];
  return <>{label}{next && <div className="sub">Renew before {showDate(next.until)}</div>}</>;
}
