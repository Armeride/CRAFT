import { DocumentLocations } from './ImportPreview.js';
import type { EntityDetail } from '../../server/contracts.js';
import type { QueryEnvelope } from '../../../packages/indexer/src/types.js';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ManualInspection, ProposalDetail, ProposalRow, ProposalSource } from '../../../packages/tasks/src/manual-contracts.js';
import { api, ApiError, remember, runCommand, stored } from './api.js';

interface Props {
  inspection: ManualInspection;
  baselineId: string;
  disabled: boolean;
  refresh: () => Promise<ManualInspection>;
  report: (error: unknown) => void;
}

function Original({ source, runId }: Readonly<{ source: ProposalSource; runId: string }>) {
  const { t } = useTranslation();
  const [text, setText] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function read() {
    setBusy(true);
    setError('');
    try {
      const [entityId, revisionId] = source.key.split('/');
      const { data } = await api<QueryEnvelope<EntityDetail>>('/api/runs/' + runId + '/query', {
        operation: 'exact', view: 'working', args: { entityId, revisionId },
      });
      if (data.sourceDigest !== source.sourceDigest || data.bodyDigest !== source.bodyDigest)
        throw new ApiError('BASE_CHANGED', {});
      setText(data.body);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.code : 'REQUEST_FAILED');
    } finally { setBusy(false); }
  }
  return <>
    <button className="text-button" disabled={busy} aria-expanded={text !== undefined}
      onClick={() => { if (text === undefined) void read(); else setText(undefined); }}>
      {t(text === undefined ? 'work.source' : 'common.close')}
    </button>
    {error && <p role="alert">{t('errors.' + error, { defaultValue: t('errors.REQUEST_FAILED') })}</p>}
    {text !== undefined && <pre tabIndex={0}>{text}</pre>}
  </>;
}

function Pins({ sources, runId }: Readonly<{ sources: ProposalSource[]; runId: string }>) {
  const { t } = useTranslation();
  return <details open><summary>{t('proposal.pins')} · {sources.length}</summary>
    {!sources.length && <p>{t('proposal.unknown')}</p>}
    <ul>{sources.map((source, index) => {
      const { role, key, title, anchor, reference, imported } = source;
      return <li key={index}><span className="badge">{t((reference ? 'relation.' : 'proposal.') + role)}</span>{' '}
        {title} · <code>{key}{anchor && '#' + anchor}</code>
        {reference && <> · {t('proposal.' + (reference.propagation === 'none' ? 'noPropagation' : reference.propagation))}
          {reference.rationale && <p>{reference.rationale}</p>}</>}
        <Original source={source} runId={runId}/>
        {imported?.document && <DocumentLocations document={imported.document} commit={imported.commit}/>}
        {imported && !imported.document && <p><code>{imported.path} · {imported.commit} · {imported.digest}</code></p>}
      </li>;
    })}</ul>
  </details>;
}

function Differences({ detail, parent, choose }: Readonly<{
  detail: ProposalDetail; parent: number; choose: (value: number) => void;
}>) {
  const { t } = useTranslation();
  const { diff, meta, body } = detail;
  return <>
    <details open><summary>{t('proposal.body')}</summary><pre tabIndex={0}>{body}</pre></details>
    {meta.parents.length > 1 && <label>{t('proposal.parent')}
      <select value={parent} onChange={event => { choose(Number(event.target.value)); }}>
        {meta.parents.map((id, index) => <option key={id} value={index}>{id}</option>)}
      </select></label>}
    {diff ? <>
      <details><summary>{t('proposal.before')} · {meta.parents[parent]}</summary><pre tabIndex={0}>{diff.body.before}</pre></details>
      <details open><summary>{t('doc.content')} · {t('proposal.parent')} {meta.parents[parent]}</summary>
        {diff.body.changed ? <>
          <p>{t('revisions.removed')} · L{diff.body.hunk.startLine}</p>
          <pre tabIndex={0} className="diff-removed">{diff.body.hunk.removed.join('\n') || '∅'}</pre>
          <p>{t('revisions.added')}</p>
          <pre tabIndex={0} className="diff-added">{diff.body.hunk.added.join('\n') || '∅'}</pre>
        </> : <p>{t('revisions.same')}</p>}
      </details>
    </> : <p>{t('proposal.new')}</p>}
    <details><summary>{t('proposal.fields')}</summary>
      {diff ? diff.fields.map(field => <div key={field.pointer}><code>{field.pointer}</code>
        <pre tabIndex={0} className="diff-removed">{field.before === undefined ? '∅' : JSON.stringify(field.before, null, 2)}</pre>
        <pre tabIndex={0} className="diff-added">{field.after === undefined ? '∅' : JSON.stringify(field.after, null, 2)}</pre>
      </div>) : <pre tabIndex={0}>{JSON.stringify(meta, null, 2)}</pre>}
    </details>
  </>;
}

function Impact({ detail }: Readonly<{ detail: ProposalDetail }>) {
  const { t } = useTranslation();
  return <>
    <details open><summary>{t('proposal.check')} · {detail.diagnostics.length}</summary>
      {detail.diagnostics.map((issue, index) => <p key={index}>
        <span className="badge">{t(issue.blocksApproval ? 'diagnostics.blocking' : 'diagnostics.advisory')}</span>{' '}
        {t('diagnostic.' + issue.code, { defaultValue: t('diagnostic.generic', { code: issue.code }) })}
        <code> {issue.code} {issue.pointer}</code>
      </p>)}
    </details>
    <details><summary>{t('proposal.impact')}</summary>
      {detail.impacts.map(({ target, paths, truncated }) => <section key={target}>
        <strong>{target}</strong>
        {!paths.length && <p>{t('inspector.noImpact')}</p>}
        <ul>{paths.map(path => <li key={path.source}>
          {t(path.selected ? 'baseline.selected' : 'proposal.other')} · <code>{path.source}</code>
          {' → '}{path.relations.map(role => t('relation.' + role)).join(' → ')}
        </li>)}</ul>
        {truncated && <p>{t('refs.truncated')}</p>}
      </section>)}
    </details>
  </>;
}

function Decisions({ detail, props }: Readonly<{ detail: ProposalDetail; props: Props }>) {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState('');
  const [saving, setSaving] = useState(false);
  const { inspection, report, disabled, refresh } = props;
  async function record() {
    setSaving(true);
    try {
      const { runId } = inspection.run;
      await runCommand(runId, async send => {
        const url = '/api/runs/' + runId + '/manual';
        const current = await send<ManualInspection>(url);
        if (current.reviewSnapshot !== inspection.reviewSnapshot) throw new ApiError('BASE_CHANGED', {});
        return send(url, {
          expectedSnapshot: current.snapshot, requestId: crypto.randomUUID(),
          command: { type: 'review', entityId: detail.target.entity_id, revisionId: detail.target.revision_id, outcome },
        });
      });
      setOutcome('');
      await refresh();
    } catch (error) { report(error); }
    finally { setSaving(false); }
  }
  return <details open><summary>{t('proposal.history')} · {detail.decisions.length}</summary>
    <p><code>{detail.row.key}</code></p>
    <ul>{detail.decisions.map(({ review, current }) => <li key={review.id}>
      <strong>{t('manual.outcome.' + review.outcome)}</strong> · {t(current ? 'proposal.current' : 'proposal.old')}
      <br/>{review.reviewer.id} · <time>{review.created_at}</time> · <code>{review.id}</code>
    </li>)}</ul>
    <label>{t('proposal.decision')}<select disabled={saving || disabled} value={outcome}
      onChange={event => { setOutcome(event.target.value); }}>
      <option value="">—</option>
      {['accepted', 'changes_requested', 'rejected'].map(value =>
        <option value={value} key={value}>{t('manual.outcome.' + value)}</option>)}
    </select></label>
    <button className="secondary-button" disabled={disabled || !outcome || saving}
      onClick={() => { void record(); }}>{t('proposal.record')}</button>
  </details>;
}

const identity = (row: ProposalRow) => row.proposalId + '/' + row.key;

function ProposalContent({ row, props }: Readonly<{ row: ProposalRow; props: Props }>) {
  const { t } = useTranslation();
  const [parent, setParent] = useState(0);
  const { inspection, baselineId } = props;
  const [result, setResult] = useState<{ url: string; data?: ProposalDetail; error?: string }>();
  const query = new URLSearchParams({ snapshot: inspection.reviewSnapshot, baselineId, change: String(row.change) });
  if (parent) query.set('parent', String(parent));
  const url = '/api/runs/' + inspection.run.runId + '/proposals/' + row.proposalId + '?' + query.toString();
  useEffect(() => {
    let active = true;
    void api<ProposalDetail>(url).then(data => {
      if (active) setResult({ url, data });
    }).catch((error: unknown) => {
      if (active) setResult({ url, error: error instanceof ApiError ? error.code : 'REQUEST_FAILED' });
    });
    return () => { active = false; };
  }, [url]);
  if (!result || result.url !== url) return <p role="status">{t('common.loading')}</p>;
  const detail = result.data;
  if (!detail) return <p role="alert">{t('errors.' + (result.error ?? 'REQUEST_FAILED'), { defaultValue: t('errors.REQUEST_FAILED') })}</p>;
  return <article>
    <h4 role="status">{row.title} · {t(detail.selected ? 'baseline.selected' : 'baseline.unselected')}</h4>
    <p><code>{row.key} · {row.proposalId}</code></p>
    <p>{t('manual.basis')} · <code>{detail.baseCommit}</code></p>
    {row.selections.length > 0 && <p>{t('proposal.select')} · {row.selections.join(', ')}</p>}
    <Pins sources={detail.sources} runId={inspection.run.runId}/>
    <Differences detail={detail} parent={parent} choose={setParent}/>
    <Impact detail={detail}/>
    <Decisions detail={detail} props={props}/>
  </article>;
}

export function ProposalReview(props: Readonly<Props>) {
  const { t } = useTranslation();
  const { inspection, refresh, report } = props;
  const storage = 'craft.proposal:' + inspection.run.runId;
  const [selection, setSelection] = useState(() => stored(storage) ?? '');
  const [filter, setFilter] = useState('');
  const rows = inspection.proposalRows;
  const sources = [...new Set(rows.flatMap(row => row.sources))].sort((left, right) => left.localeCompare(right));
  const visible = rows.filter(row => !filter || (filter === '?' ? !row.sources.length : row.sources.includes(filter)));
  const selected = visible.find(row => identity(row) === selection);
  function choose(value: string) {
    remember(storage, value);
    setSelection(value);
  }
  return <section className="proposal-review" aria-label={t('proposal.title')}>
    <div className="section-heading"><h3>{t('proposal.title')} · {visible.length}</h3>
      <button className="text-button" onClick={() => { void refresh().catch(report); }}>{t('common.refresh')}</button>
    </div>
    <p className="helper-text">{t('proposal.hint')}</p>
    <label>{t('proposal.source')}<select value={filter} onChange={event => { setFilter(event.target.value); choose(''); }}>
      <option value="">{t('proposal.all')}</option>
      {sources.map(value => <option key={value} value={value}>{value}</option>)}
      {rows.some(row => !row.sources.length) && <option value="?">{t('proposal.unknown')}</option>}
    </select></label>
    <label>{t('proposal.choose')}<select value={selected ? selection : ''} onChange={event => { choose(event.target.value); }}>
      <option value="">{t('proposal.open')}</option>
      {visible.map(row => <option key={identity(row)} value={identity(row)}>
        {row.title} · {t(row.added ? 'proposal.add' : 'proposal.select')} · {row.key} · {row.proposalId}
      </option>)}
    </select></label>
    {selected && <ProposalContent key={selection} row={selected} props={props}/>}
  </section>;
}
