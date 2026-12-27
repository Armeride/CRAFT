import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FollowUp, Preview, SourceChoice } from '../../../packages/tasks/src/handoff-contracts.js';
import type { ResumeContext } from '../../../packages/tasks/src/resume-contracts.js';
import type { Target } from '../../../packages/tasks/src/section-contracts.js';
import { api, ApiError } from './api.js';

interface Props {
  context: ResumeContext;
  path: string;
  disabled: boolean;
  update: (value: ResumeContext) => void;
  report: (error: unknown) => void;
}

const pin = (row: Target) => row.entityId + '/' + row.revisionId;

export function Handoff({ context, path, disabled, update, report }: Readonly<Props>) {
  const { t } = useTranslation();
  const { requests, proposals, unfinished, digest, omitted } = context.handoff;
  const [choices, setChoices] = useState<SourceChoice[]>([]);
  const [choice, setChoice] = useState('');
  const [start, setStart] = useState(0), [end, setEnd] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const source = choices.find(item => pin(item) === choice);
  const count = requests.filter(item => item.state === 'open').length;
  function run(action: () => Promise<void>) {
    setBusy(true);
    void action().catch(report).finally(() => { setBusy(false); });
  }
  function choose(item?: SourceChoice) {
    setChoice(item ? pin(item) : '');
    setStart(0);
    setEnd(Math.min(500, item?.length ?? 0));
    setPreview(undefined);
  }
  function load(target?: Target) {
    run(async () => {
      const list = await api<SourceChoice[]>(path + '/sources');
      const match = target ? list.find(item => pin(item) === pin(target)) : list[0];
      if (!match) throw new ApiError('REVISION_NOT_FOUND', {});
      setChoices(list);
      choose(match);
    });
  }
  function read(row: Target, from: number, to: number, expected?: string) {
    run(async () => {
      setPreview(undefined);
      const value = await api<Preview>(path + '/passage', {
        entityId: row.entityId, revisionId: row.revisionId, start: from, end: to,
      });
      if (expected && value.passage.digest !== expected) throw new ApiError('BASE_CHANGED', {});
      setPreview(value);
    });
  }
  function change(row?: FollowUp) {
    run(async () => {
      const command = row ? { id: row.id, action: row.state === 'open' ? 'resolve' : 'reopen' }
        : { action: 'add', passage: preview?.passage, text };
      const next = await api<ResumeContext>(path + '/follow-ups',
        { ...command, checkpointId: context.checkpointId, expectedDigest: digest });
      update(next);
      if (!row) {
        setText('');
        setPreview(undefined);
      }
    });
  }
  const range = preview?.passage;
  const ready = range && pin(range) === choice && start === range.start && end === range.end;
  return <details className="output-checks" open={requests.length > 0 || unfinished.length > 0 || undefined}>
    <summary>{t('handoff.title')} · {t('handoff.count', { count })}</summary>
    <p>{t('handoff.hint')}</p>
    <p>{t('handoff.basis')} <code>{context.runBasis}</code></p>
    <p>{t('handoff.target')} <code>{context.currentTarget}</code></p>
    <p>{t('handoff.checkpoint')} <code>{context.checkpointId}</code></p>
    {unfinished.map(id => <p key={id}>{t('handoff.unknown')} <code>{id}</code></p>)}
    <fieldset disabled={disabled || busy}>
      <legend>{t('handoff.title')}</legend>
      {context.changedInputs.map(row => row.preservedRevision && (
        <button key={row.entityId} type="button" className="secondary-button" onClick={() => {
          if (row.preservedRevision) load({ entityId: row.entityId, revisionId: row.preservedRevision });
        }}>{t('handoff.recheck')} · {row.entityId}/{row.preservedRevision}</button>
      ))}
      {proposals.map(row => <div key={row.proposalId + pin(row)}>
        <button type="button" className="secondary-button" onClick={() => { load(row); }}>
          {t('handoff.' + row.status)} · {pin(row)}
        </button> <code>{row.proposalId}</code>
      </div>)}
      {omitted > 0 && t('resume.omitted', { count: omitted })}
      {!requests.length && <p>{t('handoff.empty')}</p>}
      {requests.length >= 30 && <p>{t('handoff.limit')}</p>}
      {requests.map(row => <div key={row.id}>
        <strong>{t('handoff.' + row.state)} · {t('handoff.' + row.evidence)}</strong>
        <p>{row.text}</p>
        <code>{row.checkpointId}</code>
        <button type="button" className="secondary-button" disabled={row.evidence === 'missing'}
          onClick={() => { read(row, row.start, row.end, row.digest); }}>
          {t('handoff.view')} · {pin(row)} [{row.start}, {row.end})
        </button>
        <button type="button" className="secondary-button" onClick={() => { change(row); }}>
          {t(row.state === 'open' ? 'handoff.resolve' : 'handoff.reopen')}
        </button>
      </div>)}
      {preview && <div role="status">
        <code>{pin(preview.passage)} [{preview.passage.start}, {preview.passage.end})</code>
        <pre>{preview.excerpt}</pre>
      </div>}
      <button type="button" className="secondary-button" onClick={() => { load(); }}>{t('handoff.new')}</button>
      {source && <>
        <label>{t('handoff.source')}<select value={choice} onChange={event => {
          choose(choices.find(item => pin(item) === event.target.value));
        }}>{choices.map(item => <option key={pin(item)} value={pin(item)}>{item.title} · {pin(item)}</option>)}</select></label>
        <small>{t('handoff.range', { count: source.length })}</small>
        <label>{t('handoff.start')}<input type="number" min={0} max={source.length - 1} value={start}
          onChange={event => { setStart(Number(event.target.value)); setPreview(undefined); }}/></label>
        <label>{t('handoff.end')}<input type="number" min={start + 1} max={source.length} value={end}
          onChange={event => { setEnd(Number(event.target.value)); setPreview(undefined); }}/></label>
        <button type="button" className="secondary-button" onClick={() => { read(source, start, end); }}
          disabled={start < 0 || end <= start || end > source.length || end - start > 2000}>{t('handoff.view')}</button>
        <label>{t('handoff.text')}<textarea maxLength={600} value={text}
          onChange={event => { setText(event.target.value); }}/></label>
        <button type="button" className="primary-button" disabled={!ready || !text.trim() || requests.length >= 30}
          onClick={() => { change(); }}>{t('handoff.save')}</button>
      </>}
    </fieldset>
  </details>;
}
