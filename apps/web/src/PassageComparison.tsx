import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentExecution, PassageReview } from '../../../packages/agent-core/src/contracts.js';
import { api } from './api.js';
import type { Passage } from './passage.js';

export function SelectionNotice({ pin, stale, clear, busy }: Readonly<{
  pin: Passage; stale: boolean; clear: () => void; busy: boolean;
}>) {
  const { t } = useTranslation();
  const { revisionId, start, end } = pin.selection;
  return <section role="status">
    <strong>{revisionId} · {t('passage.range', { start, end })}</strong>
    {stale && <p role="alert">{t('passage.stale')}</p>}
    <pre tabIndex={0} className="passage-quote">{pin.quote}</pre>
    <button className="text-button" disabled={busy} onClick={clear}>{t('passage.clear')}</button>
  </section>;
}

function ranges(items: { start: number; end: number }[]) {
  return items.map(item => '[' + String(item.start) + ', ' + String(item.end) + ')').join(', ') || '∅';
}

function Comparison({ review, close }: Readonly<{ review: PassageReview; close: () => void }>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState('passage.compare');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const { prefix, suffix, original, replacement, coverage, missing } = review;
  const pending = missing + coverage.flatMap(row => row.required).filter(row => row.unread?.length !== 0).length;
  const difference = original === replacement ? <p>{t('revisions.same')}</p> : <>
    <h3>{t('revisions.removed')}</h3><pre tabIndex={0} className="diff-removed">{original}</pre>
    <h3>{t('revisions.added')}</h3><pre tabIndex={0} className="diff-added">{replacement}</pre>
  </>;
  return <dialog className="passage-review" ref={dialog} aria-label={t('passage.compare')} onClose={close}>
    <div className="passage-tools">
      {['passage.compare', 'passage.before', 'passage.after'].map(key =>
        <button className="secondary-button" key={key} aria-pressed={mode === key} onClick={() => { setMode(key); }}>{t(key)}</button>)}
      <button className="text-button" onClick={() => dialog.current?.close()}>{t('common.close')}</button>
    </div>
    {mode === 'passage.compare' ? difference : <pre tabIndex={0} key={mode}>{prefix}<mark ref={node => { node?.scrollIntoView({ block: 'center' }); }}>
      {mode === 'passage.before' ? original : replacement}</mark>{suffix}</pre>}
    <h3>{t('passage.read')}</h3>
    {coverage.map(row => {
      const label = row.target === 'draft' ? t('passage.before') : row.target.entityId + '/' + row.target.revisionId;
      return <p key={label}><strong>{label}</strong> · {ranges(row.read)} · {t('passage.unread')} {ranges(row.unread)}</p>;
    })}
    {pending > 0 && <p>{t('passage.missing', { count: pending })}</p>}
  </dialog>;
}

export function PassageComparison({ execution, selection, report }: Readonly<{
  execution: AgentExecution; selection: Passage['selection']; report: (error: unknown) => void;
}>) {
  const { t } = useTranslation();
  const [review, setReview] = useState<PassageReview>();
  const [loading, setLoading] = useState(false);
  async function open() {
    setLoading(true);
    try { setReview(await api<PassageReview>('/api/agent-executions/' + execution.id + '/passage')); }
    catch (error) { report(error); }
    finally { setLoading(false); }
  }
  const { start, end, revisionId } = selection;
  return <>
    <p>{revisionId} · {t('passage.range', { start, end })}</p>
    {execution.code === 'BASE_CHANGED' && <p>{t('passage.stale')}</p>}
    {execution.state === 'completed' && execution.passage?.after &&
      <button className="secondary-button" aria-disabled={loading} onClick={() => { if (!loading) void open(); }}>{t('passage.compare')}</button>}
    {review && <Comparison review={review} close={() => { setReview(undefined); }}/>}
  </>;
}
