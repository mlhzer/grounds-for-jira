import { useCallback, useEffect, useRef, useState } from 'react';
import { view } from '@forge/bridge';
import { addPdf, call, SAMPLE } from './lib.js';
import Home from './Home.jsx';
import RequestForm from './RequestForm.jsx';
import CaseView from './CaseView.jsx';

export default function App() {
  const [data, setData] = useState(null);
  const [screen, setScreen] = useState({ name: 'home' });
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null);
  const [site, setSite] = useState('');
  const timer = useRef();

  const say = useCallback((text, tone = 'ok') => {
    clearTimeout(timer.current);
    setNote({ text, tone });
    if (tone === 'ok') timer.current = setTimeout(() => setNote(null), 5000);
  }, []);

  /** Runs one action at a time, shows progress and reports problems in plain words. */
  const run = useCallback(async (label, fn) => {
    setBusy(label);
    setNote(null);
    try { return await fn(); } catch (e) { say(e.message, 'error'); return null; } finally { setBusy(''); }
  }, [say]);

  const refresh = useCallback(() => run('Loading', async () => { const d = await call('bootstrap'); setData(d); return d; }), [run]);

  useEffect(() => {
    refresh();
    view.getContext().then((c) => setSite(c.siteUrl || '')).catch(() => {});
  }, [refresh]);

  const goHome = () => { setCurrent(null); setScreen({ name: 'home' }); refresh(); };
  const open = (id) => run('Opening the case', async () => { setCurrent(await call('getCase', { id })); setScreen({ name: 'case' }); });

  const addFiles = (c, files) => run('Reading documents', async () => {
    let next = c;
    const list = [...files];
    for (const [i, file] of list.entries()) {
      setBusy(`Reading ${i + 1} of ${list.length}: ${file.name}`);
      next = await addPdf(next, file);
      setCurrent(next);
    }
    const unread = next.documents.slice(-list.length).filter((d) => !d.readable).length;
    say(unread ? `${unread} of the added PDFs ${unread === 1 ? 'has no readable text and needs' : 'have no readable text and need'} a manual review.` : `${list.length} ${list.length === 1 ? 'document' : 'documents'} read. Review the facts below: only confirmed facts count.`, unread ? 'error' : 'ok');
    return next;
  });

  const loadSample = (projectKey) => run('Creating the sample case', async () => {
    let next = await call('createCase', { scope: SAMPLE.scope, projectKey, sample: true });
    setCurrent(next);
    setScreen({ name: 'case' });
    const list = SAMPLE.first();
    for (const [i, file] of list.entries()) {
      setBusy(`Reading ${i + 1} of ${list.length}: ${file.name}`);
      next = await addPdf(next, file);
      setCurrent(next);
    }
    say('Sample loaded. Four PDFs were read and attached to the work item. Nothing counts until you confirm it.');
  });

  const act = (label, name, payload, done) => run(label, async () => {
    const next = await call(name, { id: current.id, ...payload });
    setCurrent(next);
    if (done) say(done);
    return next;
  });

  const remove = (c) => run('Removing the case', async () => {
    const r = await call('deleteCase', { id: c.id });
    setCurrent(null);
    setScreen({ name: 'home' });
    setData(await call('bootstrap'));
    say(r.issueDeleted ? `Sample removed, including work item ${r.issueKey}.` : `Case removed. Work item ${r.issueKey} is still in Jira.`);
  });

  return (
    <div className="app">
      <div className="live" aria-live="polite">
        {busy && <div className="progress"><span className="spinner" />{busy}</div>}
        {note && (
          <div className={`note note-${note.tone}`} role={note.tone === 'error' ? 'alert' : 'status'}>
            <span>{note.text}</span>
            <button type="button" className="link" onClick={() => setNote(null)}>Dismiss</button>
          </div>
        )}
      </div>
      {screen.name === 'home' && <Home data={data} busy={!!busy} onOpen={open} onNew={() => setScreen({ name: 'form' })} onSample={loadSample} onRetry={refresh} />}
      {screen.name === 'form' && (
        <RequestForm
          projects={data?.projects || []}
          existing={screen.edit ? current : null}
          busy={!!busy}
          onCancel={() => setScreen({ name: screen.edit ? 'case' : 'home' })}
          onSubmit={async (payload) => {
            const c = screen.edit
              ? await act('Checking the new request', 'saveScope', { scope: payload.scope }, 'Request updated. Coverage was checked again.')
              : await run('Creating the case', async () => { const n = await call('createCase', payload); setCurrent(n); say(`Case created on work item ${n.issue.key}. Add the supplier's PDFs next.`); return n; });
            if (c) setScreen({ name: 'case' });
          }}
        />
      )}
      {screen.name === 'case' && current && (
        <CaseView key={current.id} c={current} site={site} busy={!!busy} act={act} onBack={goHome} onEdit={() => setScreen({ name: 'form', edit: true })} onFiles={(f) => addFiles(current, f)} onRemove={() => remove(current)} />
      )}
    </div>
  );
}
