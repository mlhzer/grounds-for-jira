import { useState } from 'react';
import { router } from '@forge/bridge';
import { showDate } from '@engine/coverage.js';
import { sayPlace } from '@engine/vocab.js';
import Documents from './Documents.jsx';
import { hasReply, SAMPLE } from './lib.js';
import { Button, Icon, joined, LABEL, Quote, showValue, Status, when } from './ui.jsx';

const GROUP = { entity: 'Company', service: 'Service', country: 'Countries', data: 'Data', dates: 'Dates', exclusions: 'Limits' };

export default function CaseView({ c, site, busy, act, onBack, onEdit, onFiles, onRemove }) {
  const { scope: s, result: r } = c;
  const [picked, setPicked] = useState(null);
  const [panel, setPanel] = useState(null);
  const waiting = c.documents.reduce((n, d) => n + d.facts.filter((f) => f.status === 'draft').length, 0);

  // Start on the first problem, so the reason is visible without a click.
  const cells = r.requirements.flatMap((q) => q.cells.map((x) => ({ ...x, req: q })));
  const chosen = cells.find((x) => picked === `${x.req.id}|${x.dim}|${x.need}`)
    || ['gap', 'expired', 'conflicting', 'unverified', 'covered'].map((st) => cells.find((x) => x.status === st && !x.blocked)).find(Boolean);

  return (
    <main>
      <div className="crumbs">
        <button type="button" className="link" onClick={onBack}><Icon name="back" />All requests</button>
        <button type="button" className="link" onClick={() => router.open(`${site}/browse/${c.issue.key}`)}>Open {c.issue.key} in Jira<Icon name="out" /></button>
      </div>

      <header className="case-head">
        <div>
          <h1>{s.service}</h1>
          <dl className="facts">
            <div><dt>Company</dt><dd>{s.supplier}</dd></div>
            <div><dt>Countries</dt><dd>{joined(s.countries)}</dd></div>
            <div><dt>Data</dt><dd>{joined(s.dataTypes)}</dd></div>
            <div><dt>Approval</dt><dd>{showDate(s.approval)}</dd></div>
            <div><dt>Contract</dt><dd>{showDate(s.start)} to {showDate(s.end)}</dd></div>
          </dl>
        </div>
        <Button onClick={onEdit} disabled={busy}>Change request</Button>
      </header>

      <Decision c={c} />

      <section className={`verdict ${r.ready ? 'yes' : 'no'}`} aria-label="Verdict">
        <div>
          <h2>{r.headline}</h2>
          <p>{r.summary}{waiting > 0 && ` ${waiting} ${waiting === 1 ? 'fact is' : 'facts are'} waiting for your review.`}</p>
          {r.ready && r.renewals.map((x) => <p key={x.id} className="renew">Renew the {x.name.toLowerCase()} before {showDate(x.until)}. The contract runs until {showDate(s.end)}.</p>)}
        </div>
        <div className="row">
          {!r.ready && <Button onClick={() => setPanel(panel === 'letter' ? null : 'letter')} disabled={!c.documents.length} aria-expanded={panel === 'letter'}>Ask the supplier</Button>}
          <Button kind={r.ready ? 'primary' : 'default'} onClick={() => setPanel(panel === 'decide' ? null : 'decide')} aria-expanded={panel === 'decide'}>Record decision</Button>
        </div>
      </section>

      {panel === 'letter' && !r.ready && <Letter c={c} busy={busy} act={act} waiting={waiting} onClose={() => setPanel(null)} />}
      {panel === 'decide' && <Decide ready={r.ready} busy={busy} onClose={() => setPanel(null)} onDecide={async (type, note) => { if (await act('Recording the decision', 'decide', { type, note }, `Decision recorded and added to ${c.issue.key} as a comment.`)) setPanel(null); }} />}

      <section className="card map-card">
        <h2>Coverage map</h2>
        <div className="scroll">
          <CoverageMap r={r} s={s} chosen={chosen} onPick={(x) => setPicked(x)} />
        </div>
        {chosen && <Detail cell={chosen} />}
      </section>

      <Documents c={c} busy={busy} act={act} onFiles={onFiles} />

      <footer className="foot">
        {c.sample && !hasReply(c) && <Button onClick={() => onFiles(SAMPLE.reply())} disabled={busy}>Add the supplier's reply (sample)</Button>}
        <Remove sample={c.sample} busy={busy} issueKey={c.issue.key} onRemove={onRemove} />
      </footer>
    </main>
  );
}

/** Rows are what must be proven. Columns are what this request needs. */
function CoverageMap({ r, s, chosen, onPick }) {
  const cols = [['entity', s.supplier], ['service', s.service], ...s.countries.map((x) => ['country', x]), ...s.dataTypes.map((x) => ['data', x]), ['dates'], ['exclusions']];
  const groups = [];
  cols.forEach(([d]) => { const g = groups[groups.length - 1]; if (g && g.d === d) g.n += 1; else groups.push({ d, n: 1 }); });
  return (
    <table className="map">
      <thead>
        <tr><th rowSpan={2} scope="col">Must be proven by</th>{groups.map((g) => <th key={g.d} colSpan={g.n} scope="colgroup" className="group">{GROUP[g.d]}</th>)}</tr>
        <tr>{cols.map(([d, n]) => <th key={d + n} scope="col" className="need">{n || (d === 'dates' ? 'In force' : 'Exclusions')}</th>)}</tr>
      </thead>
      <tbody>
        {r.requirements.map((q) => (
          <tr key={q.id}>
            <th scope="row"><span>{q.name}</span><small>{countOf(q)}</small></th>
            {cols.map(([d, n]) => {
              const x = q.cells.find((k) => k.dim === d && (d === 'dates' || d === 'exclusions' || k.need === n));
              if (!x) return <td key={d + n} className="skip"><span className="sr">Not needed</span></td>;
              const id = `${q.id}|${x.dim}|${x.need}`;
              const on = chosen && `${chosen.req.id}|${chosen.dim}|${chosen.need}` === id;
              return (
                <td key={d + n}>
                  <button type="button" className={`cell s-${x.status} ${x.blocked ? 'blocked' : ''} ${on ? 'on' : ''}`} onClick={() => onPick(id)} aria-pressed={on} aria-label={`${q.name}, ${GROUP[d]} ${n || ''}: ${LABEL[x.status]}`}>
                    <Icon name={x.status} />{LABEL[x.status]}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "1 of 2 documents counts": a document that is set aside is never hidden. */
function countOf({ documents: d, setAside: a }) {
  if (!d.length) return 'No document';
  const n = d.length - a.length;
  if (d.length === 1) return n ? '1 document counts' : '1 document, does not count';
  return `${n ? `${n} of` : 'None of'} ${d.length} documents ${n > 1 ? 'count' : 'counts'}`;
}

function Detail({ cell }) {
  const aside = cell.req.setAside.filter((d) => !cell.facts.some((f) => f.docId === d.docId) && !cell.reason.includes(d.reason));
  return (
    <div className="detail" aria-live="polite">
      <div>
        <Status status={cell.status} />
        <h3>{cell.req.name}: {['dates', 'exclusions'].includes(cell.dim) ? GROUP[cell.dim].toLowerCase() : cell.need}</h3>
        <p className="reason">{cell.reason}</p>
        <p className="sub">What counts: {cell.req.rule}</p>
      </div>
      <div className="sources">
        {cell.facts.map((f) => (
          <figure key={f.docId + f.factId}>
            <Quote fact={f} />
            <figcaption><b>{f.docName}</b>, page {f.page}. {f.confirmed ? `Confirmed by ${f.confirmedBy}, ${when(f.confirmedAt)}` : 'Not confirmed yet'}</figcaption>
          </figure>
        ))}
        {!cell.facts.length && <p className="sub">There is no passage to show, because no document says anything about this.</p>}
        {aside.map((d) => (
          <figure key={d.docId} className="aside">
            <p><b>Does not count:</b> {d.reason}</p>
            {d.facts.slice(0, 2).map((f) => <div key={f.factId}><Quote fact={f} /><figcaption><b>{f.docName}</b>, page {f.page}</figcaption></div>)}
          </figure>
        ))}
      </div>
    </div>
  );
}

function Letter({ c, busy, act, waiting, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(c.letter); setCopied(true); } catch { document.getElementById('letter')?.select(); setCopied(document.execCommand?.('copy')); }
  };
  return (
    <section className="card panel">
      <h2>What to ask the supplier for</h2>
      <p className="sub">Written from the open gaps only. Check it before you send it.{waiting > 0 && <strong className="warn"> {waiting} {waiting === 1 ? 'fact is' : 'facts are'} still waiting for your review, so this may ask for things you already have.</strong>}</p>
      <textarea id="letter" readOnly value={c.letter} rows={Math.min(22, c.letter.split('\n').length + 1)} />
      <div className="row end">
        <Button onClick={onClose}>Close</Button>
        <Button onClick={copy}>{copied ? 'Copied' : 'Copy text'}</Button>
        <Button kind="primary" busy={busy} onClick={async () => { if (await act('Adding the comment', 'postLetter', {}, `Added to ${c.issue.key} as a comment.`)) onClose(); }}>Add to {c.issue.key} as a comment</Button>
      </div>
    </section>
  );
}

function Decide({ ready, busy, onDecide, onClose }) {
  const [type, setType] = useState(ready ? 'approved' : 'rejected');
  const [note, setNote] = useState('');
  const needsNote = type !== 'approved';
  return (
    <section className="card panel">
      <h2>Record the decision</h2>
      <div className="choices" role="radiogroup" aria-label="Decision">
        {[['approved', 'Approve', ready ? 'The evidence covers this request.' : 'Not available: the evidence does not cover this request.'], ['exception', 'Approve with an exception', 'You accept the open gaps and say why.'], ['rejected', 'Do not approve', 'The request stops here.']].map(([k, t, d]) => (
          <label key={k} className={`choice ${type === k ? 'on' : ''} ${k === 'approved' && !ready ? 'off' : ''}`}><input type="radio" name="type" checked={type === k} disabled={k === 'approved' && !ready} onChange={() => setType(k)} /><span><b>{t}</b><small>{d}</small></span></label>
        ))}
      </div>
      <label>Reason{needsNote ? '' : ' (optional)'}<textarea rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="row end"><Button onClick={onClose}>Cancel</Button><Button kind="primary" busy={busy} disabled={needsNote && note.trim().length < 10} onClick={() => onDecide(type, note)}>Record decision</Button></div>
    </section>
  );
}

/** Says exactly what was approved, and notices when the request has moved beyond it. */
function Decision({ c }) {
  const d = c.decision;
  if (!d) return null;
  const a = d.scope;
  const s = c.scope;
  const label = { approved: 'Approved', exception: 'Approved with an exception', rejected: 'Not approved' }[d.type];
  const extra = [
    a.supplier !== s.supplier && `the company ${s.supplier}`, a.service !== s.service && s.service,
    ...s.countries.filter((x) => !a.countries.includes(x)).map(sayPlace), ...s.dataTypes.filter((x) => !a.dataTypes.includes(x)).map((x) => x.toLowerCase()),
    s.end > a.end && `use after ${showDate(a.end)}`, s.start < a.start && `use before ${showDate(a.start)}`,
  ].filter(Boolean);
  return (
    <section className={`decision ${d.current ? '' : 'stale'} d-${d.type}`}>
      <h2>{d.current ? label : `${label}, but not for this`}</h2>
      {!d.current && <p><b>{extra.length ? `The decision did not include ${joined(extra)}.` : 'The request or its evidence has changed since the decision.'}</b> It needs a new decision.</p>}
      <p>{d.type === 'rejected' ? 'Decided for' : 'Approved for'} {a.service} from {a.supplier}, {joined(a.dataTypes).toLowerCase()}, in {joined(a.countries.map(sayPlace))}, {showDate(a.start)} to {showDate(a.end)}.</p>
      {d.note && <p>Reason: {d.note}</p>}
      <p className="sub">Decided by {d.by}, {when(d.at)}</p>
    </section>
  );
}

function Remove({ sample, busy, issueKey, onRemove }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="link quiet" onClick={() => setSure(true)}>{sample ? 'Remove sample' : 'Remove case'}</button>;
  return (
    <span className="confirm">{sample ? `This deletes the sample case and work item ${issueKey}.` : `This deletes the case. Work item ${issueKey} and its attachments stay in Jira.`}
      <Button kind="danger" busy={busy} onClick={onRemove}>Delete</Button><Button onClick={() => setSure(false)}>Keep</Button></span>
  );
}

export { showValue };
