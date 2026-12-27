import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImportDocument, ImportReport } from '../../../packages/tasks/src/import-contracts.js';
import type { ProjectChoice } from '../../server/contracts.js';
import { api, ApiError } from './api.js';

type Location = ImportDocument['markers'][number] | ImportDocument['links'][number];
const needsReview = (item: Location) => 'href' in item ? item.status !== 'resolved' : item.duplicate;
function issues(document: ImportDocument) {
  return document.markers.filter(needsReview).length + document.links.filter(needsReview).length;
}

function LocationRow({ item }: Readonly<{ item: Location }>) {
  const { t } = useTranslation();
  const target = 'href' in item && item.target;
  const position = (line: number, bodyLine: number, column = 1, bodyColumn = 1) =>
    t('importMap.position', { from: [line, column].join(':'), to: [bodyLine, bodyColumn].join(':') });
  return <li>
    <strong>{t('importMap.' + ('href' in item ? item.status : item.kind))}</strong>{' '}
    <code>{'href' in item ? item.href : item.name}</code>{' '}
    {'duplicate' in item && item.duplicate && <span className="badge">{t('importMap.duplicate')}</span>}
    <div>{position(item.line, item.bodyLine, item.column, item.bodyColumn)}</div>
    {target && <div>↳ {target.path} · {position(target.line, target.bodyLine, target.column, target.bodyColumn)} · <code>{target.entityId}/{target.revisionId}</code></div>}
  </li>;
}

export function DocumentLocations({ document, commit }: Readonly<{ document: ImportDocument; commit: string }>) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(100);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const rows = expanded ? [...document.markers, ...document.links].filter(item => !onlyIssues || needsReview(item))
    .sort((a, b) => a.line - b.line || a.column - b.column) : [];
  const count = issues(document);
  return <div className="import-map"><details onToggle={event => { setExpanded(event.currentTarget.open); }}>
    <summary>{document.path} · {t('importMap.issues', { issues: count })}</summary>
    <p><code>{document.entityId}/{document.revisionId}</code></p>
    <p><code>Git {commit}<br/>SHA-256 {document.sourceDigest} → {document.bodyDigest}</code></p>
    {count > 0 && <label className="library-option"><input type="checkbox" checked={onlyIssues}
      onChange={event => { setOnlyIssues(event.target.checked); setLimit(100); }}/>{t('importMap.onlyIssues')}</label>}
    <ol>{rows.slice(0, limit).map((item, index) => <LocationRow key={index} item={item}/>)}</ol>
    {rows.length > limit && <button className="text-button" onClick={() => { setLimit(limit + 100); }}>{t('importMap.more')}</button>}
  </details></div>;
}

interface Props {
  input: { registrationId: string; paths: string[]; name: string; narrative: boolean };
  commit: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
  report: (error: unknown) => void;
  open: (choice: ProjectChoice, baselineId?: string) => void;
}

export function ImportPreview({ input, commit, busy, setBusy, report, open }: Readonly<Props>) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<ImportReport>();
  const [changed, setChanged] = useState(false);
  async function submit(write: boolean) {
    setBusy(true);
    setChanged(false);
    try {
      if (!write) {
        setPreview(undefined);
        setPreview(await api<ImportReport>('/api/library/import/preflight', { ...input, commit }));
      } else if (preview && !preview.excluded.length) {
        const result = await api<{ choice: ProjectChoice; baselineId: string }>('/api/library/import', { ...input, review: preview.review });
        open(result.choice, result.baselineId);
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BASE_CHANGED') { setPreview(undefined); setChanged(true); }
      else report(error);
    } finally { setBusy(false); }
  }
  return <>
    <button className="secondary-button" disabled={busy || !input.paths.length || !input.name.trim()} onClick={() => { void submit(false); }}>{t('importMap.preflight')}</button>
    {changed && <p role="alert">{t('importMap.changed')}</p>}
    {preview && <section className="import-map">
      <h3>{t('importMap.results')}</h3>
      <p role="status">{t('importMap.summary', { documents: preview.documents.length, excluded: preview.excluded.length,
        issues: preview.documents.reduce((total, document) => total + issues(document), 0) })}</p>
      <p>{t('importMap.hint')}</p>
      {preview.workingChanges.length > 0 && <p><strong>{t('importMap.workingChanges')}</strong> {preview.workingChanges.join(', ')}</p>}
      {preview.excluded.map(({ path, reason }, index) => <p key={index}>{path} · {t('importMap.' + reason)}</p>)}
      {preview.excluded.length > 0 && <p>{t('importMap.excludeHint')}</p>}
      {preview.documents.map(document => <DocumentLocations key={document.path} document={document} commit={preview.commit}/>)}
      <button className="primary-button" disabled={busy || preview.excluded.length > 0} onClick={() => { void submit(true); }}>{t('library.importAction')}</button>
    </section>}
  </>;
}
