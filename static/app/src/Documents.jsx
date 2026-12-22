import { useRef, useState } from 'react';
import { DOC_TYPES, showDate } from '@engine/coverage.js';
import { FIELDS } from '@engine/extract.js';
import { COUNTRIES, DATA_TYPES } from '@engine/vocab.js';
import { Button, Icon, Quote, showValue } from './ui.jsx';

export default function Documents({ c, busy, act, onFiles }) {
  const input = useRef();
  const [over, setOver] = useState(false);
  const pick = (list) => { const pdfs = [...list].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf'); if (pdfs.length) onFiles(pdfs); };
  return (
    <section className={`card docs ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) pick(e.dataTransfer.files); }}>
      <div className="docs-head">
        <div><h2>Documents</h2><p className="sub">Grounds suggests facts and shows the words they come from. Only facts you confirm count.</p></div>
        <Button icon="add" onClick={() => input.current.click()} disabled={busy}>Add PDFs</Button>
        <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      </div>
      {!c.documents.length && <p className="drop">Drop the supplier's PDFs here, or use Add PDFs. They are attached to {c.issue.key}.</p>}
      {c.documents.map((d) => <Doc key={d.id} d={d} c={c} busy={busy} act={act} />)}
    </section>
  );
}

function Doc({ d, c, busy, act }) {
  const drafts = d.facts.filter((f) => f.status === 'draft');
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const isOpen = open ?? false;
  const review = (f, status, value) => act('Saving your review', 'reviewFact', { docId: d.id, factId: f.id, status, value });
  const unclear = drafts.filter((f) => !f.value).length;
  return (
    <article className={`doc ${isOpen ? 'open' : ''}`}>
      <div className="doc-head">
        <button type="button" className="doc-title" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen}><Icon name="chevron" /><Icon name="doc" size={18} /><b>{d.name}</b></button>
        <select value={d.type} disabled={busy} onChange={(e) => act('Reading the document again', 'setDocumentType', { docId: d.id, type: e.target.value }, 'Document type changed. Its facts were found again and need a new review.')} aria-label={`Type of ${d.name}`}>
          {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="doc-state">
          {!d.readable ? <span className="warn">Manual review needed</span> : drafts.length ? <span className="todo">{drafts.length} to review</span> : <span className="sub">{d.facts.filter((f) => f.status === 'confirmed').length} confirmed</span>}
        </span>
        {d.readable && drafts.length > unclear && <Button busy={busy} onClick={() => act('Confirming', 'confirmRest', { docId: d.id }, `Facts in ${d.name} confirmed.`)}>Confirm {drafts.length - unclear}</Button>}
      </div>
      {!d.readable && <p className="unread">This PDF has no readable text, so it is probably a scan. Nothing was read from it and it counts for nothing. Ask for a text version, or review it by hand and record an exception.</p>}
      {d.totalPages > d.pages && <p className="unread">Only the first {d.pages} of {d.totalPages} pages were read, because the document is very long.</p>}
      {isOpen && d.readable && (
        <>
          <ul className="review">
            {d.facts.map((f) => (
              <li key={f.id} className={`fact f-${f.status} ${/_excluded$/.test(f.field) ? 'exc' : ''}`}>
                <div className="fact-what"><small>{FIELDS[f.field]}</small><strong>{f.value ? showValue(f) : 'Day and month unclear'}</strong></div>
                <div className="fact-said"><Quote fact={f} /><small>Page {f.page}{f.manual ? ', added by hand' : ''}</small></div>
                <div className="fact-do">
                  {f.status === 'draft' && (f.options
                    ? f.options.map((o) => <Button key={o} disabled={busy} onClick={() => review(f, 'confirmed', o)}>{showDate(o)}</Button>)
                    : <Button disabled={busy} onClick={() => review(f, 'confirmed')}>Confirm</Button>)}
                  {f.status === 'draft' && <Button kind="subtle" disabled={busy} onClick={() => review(f, 'rejected')}>Reject</Button>}
                  {f.status !== 'draft' && <><span className={`state-${f.status}`}>{f.status === 'confirmed' ? 'Confirmed' : 'Rejected'}</span><Button kind="subtle" disabled={busy} onClick={() => review(f, 'draft')}>Undo</Button></>}
                </div>
              </li>
            ))}
            {!d.facts.length && <li className="sub pad">No relevant facts were found in this document.</li>}
            {d.skipped > 0 && <li className="sub pad">Left out: {d.skipped} other services, countries or data types in this document, because this request does not need them. If you change the request, Grounds looks again.</li>}
          </ul>
          <div className="doc-foot">
            {adding ? <AddFact busy={busy} onCancel={() => setAdding(false)} onAdd={async (x) => { if (await act('Checking the quotation', 'addFact', { docId: d.id, ...x }, 'Fact added and confirmed.')) setAdding(false); }} />
              : <><button type="button" className="link" onClick={() => setAdding(true)}>Add a fact that was missed</button><button type="button" className="link quiet" disabled={busy} onClick={() => act('Removing the document', 'removeDocument', { docId: d.id }, `${d.name} no longer counts. The file is still attached to ${c.issue.key}.`)}>Remove from this check</button></>}
          </div>
        </>
      )}
    </article>
  );
}

function AddFact({ busy, onAdd, onCancel }) {
  const [x, setX] = useState({ field: 'entity', value: '', quote: '' });
  const isDate = /^(period_end|tested_on|valid_)/.test(x.field);
  const options = x.field.startsWith('country') ? [...Object.keys(COUNTRIES), 'European Union', 'European Economic Area', 'Worldwide'] : x.field.startsWith('data') ? Object.keys(DATA_TYPES) : null;
  return (
    <div className="add-fact">
      <label>Fact<select value={x.field} onChange={(e) => setX({ ...x, field: e.target.value, value: '' })}>{Object.entries(FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Value{options ? <select value={x.value} onChange={(e) => setX({ ...x, value: e.target.value })}><option value="">Choose</option>{options.map((o) => <option key={o}>{o}</option>)}</select>
        : <input type={isDate ? 'date' : 'text'} value={x.value} onChange={(e) => setX({ ...x, value: e.target.value })} />}</label>
      <label className="wide">Exact words from the PDF<input value={x.quote} onChange={(e) => setX({ ...x, quote: e.target.value })} placeholder="Copy the sentence. It must match the PDF word for word." /></label>
      <div className="row end"><Button onClick={onCancel}>Cancel</Button><Button kind="primary" busy={busy} disabled={!x.value || x.quote.trim().length < 8} onClick={() => onAdd(x)}>Add fact</Button></div>
    </div>
  );
}
