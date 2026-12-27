import { createElement, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Catalog, EntityDetail, ReverseResults } from '../../server/contracts.js';
import type { StateModelV1 } from '../../../packages/state-model/src/generated.js';
import type { JsonValue, Reference } from '../../../packages/schema/src/generated.js';
import type { QueryEnvelope } from '../../../packages/indexer/src/types.js';
import type { WorkingDraft } from './useDrafts.js';
import { query } from './api.js';
import { labelOf } from './workspace-model.js';
import { Icon } from './Icon.js';
import { DraftConflict } from './DraftConflict.js';
import type { Draft } from '../../server/contracts.js';
import { AttachImage, ManagedImage, matchImage, type ImageScope } from './ManagedImage.js';
import { ManualWorkspace } from './ManualWorkspace.js';
import { Outline, PassageEditor } from './PassageEditor.js';
import { linesOf, type Passage } from './passage.js';

export function Markdown({ text, images, title }: { text: string; images?: ImageScope; title?: string }) {
  const { t } = useTranslation();
  const [raw, setRaw] = useState(false);
  const id = useId();
  const lines = useMemo(() => linesOf(text), [text]);
  function jump(index: number) {
    const target = document.getElementById(id + String(index));
    target?.focus();
    target?.scrollIntoView({ block: 'center' });
  }
  return <div className="prose">
    <div className="passage-tools">
      <Outline lines={lines} jump={jump}/>
      <button className="text-button" aria-pressed={raw} onClick={() => setRaw(!raw)}>{t('passage.raw')}</button>
    </div>
    {raw ? <pre className="passage-source" tabIndex={0}>{lines.map(({ index, line }) =>
      <span key={index} id={id + String(index)} tabIndex={-1}>{index ? '\n' : ''}{line}</span>)}</pre>
    : lines.map(({ line, index, level, code, title: heading }) => {
      if (level && !index && heading === title) return <div key={index} tabIndex={-1} id={id + String(index)}/>;
      if (level) return createElement('h' + String(level), {
        id: id + String(index), key: index, tabIndex: -1,
      }, heading);
      if (code) return <div className="code-line" key={index}>{line || '\n'}</div>;
      const image = images ? matchImage(line) : null;
      if (image && images) return <ManagedImage key={index} scope={images} digest={image[2]!} alt={image[1]!}/>;
      return line.startsWith('> ') ? <blockquote key={index}>{line.slice(2)}</blockquote> : /^[-*] /.test(line) ? <p className="list-line" key={index}><span aria-hidden="true">·</span>{line.slice(2)}</p> : line ? <p key={index}>{line}</p> : null;
    })}
  </div>;
}
export function outgoing(detail: EntityDetail): Reference[] { const state = detail.meta.extensions['state_model'] as StateModelV1 | undefined; return detail.references ?? [...detail.meta.references, ...Object.values(state?.links ?? {})]; }
type Tab = 'content' | 'edit' | 'references' | 'revisions';
type Diff = { fields: { pointer: string }[]; body: { changed: boolean; hunk: { added: string[]; removed: string[] } } };
interface Props { pin: (value: Passage) => void; catalog: Catalog; detail: QueryEnvelope<EntityDetail>; reverse: ReverseResults | null; projectId: string; baselineId: string; choose: (entity: string, revision?: string) => void; startEdit: () => void; startChat: () => void; work: WorkingDraft | undefined; edit: (text: string) => void; save: () => void; busy: boolean; tab: Tab; setTab: (tab: Tab) => void; showWorking: boolean; setShowWorking: (value: boolean) => void; editorPreview: boolean; chatVisible: boolean; toggleChat: () => void; report: (error: unknown) => void; changed: () => void; conflict: Draft | undefined; resolveConflict: (mode: 'server' | 'fork') => void }
export type DocumentTab = Tab;
export function Document(props: Props) {
  const { t } = useTranslation(), { catalog, detail, reverse, choose, work, busy, tab, setTab } = props;
  const current = detail.data, entity = catalog.entities.find(value => value.entityId === current.entityId)!;
  const [diff, setDiff] = useState<Diff | null>(null), [focusedTab, setFocusedTab] = useState<Tab>(tab);
  useEffect(() => setFocusedTab(tab), [tab]);
  useEffect(() => setDiff(null), [current.entityId, current.revisionId]);
  const state = current.meta.extensions['state_model'] as StateModelV1 | undefined;
  const legacy = current.meta.extensions['narrative']?.['initial_state'] as { world_tick: number; values: Record<string, JsonValue> } | undefined;
  const initial = state?.record_type === 'definition' ? state.initial.source === 'declared' ? state.initial : legacy : undefined;
  const links = outgoing(current), impacts = reverse?.results ?? [], dirty = work && work.data.text !== work.savedText;
  const body = props.showWorking && work ? work.data.text : current.body;
  const label = (id: string, revision?: string) => labelOf(catalog, id, revision);
  async function compare(after: string) { if (!entity.selectedRevision) return; try { const result = await query<Diff>(props.projectId, 'diff', { entityId: current.entityId, before: entity.selectedRevision, after }, props.baselineId); setDiff(result.data); } catch (error) { props.report(error); } }
  const tabs: Tab[] = ['content', 'edit', 'references', 'revisions'];
  function changeTab(value: Tab) { if (value === 'edit' && (busy || !current.writable)) return; setFocusedTab(value); setDiff(null); if (value === 'edit') props.startEdit(); else setTab(value); }
  return <section className="document-shell"><header className="document-header"><div><div className="eyebrow">{t('kind.' + current.kind, { defaultValue: t('kind.other') })}<span aria-hidden="true">/</span>{props.showWorking && work ? t('draft.title') : t(current.selected ? 'baseline.selected' : 'baseline.unselected')}</div><h1 lang={catalog.project.language}>{current.meta.title}</h1><div className="document-meta"><span className={`badge status-${current.meta.status}`}>{t('status.' + current.meta.status)}</span><label><span className="sr-only">{t('doc.revisions')}</span><select aria-label={t('doc.revisions')} value={current.revisionId} onChange={event => choose(current.entityId, event.target.value)}>{entity.revisions.map(revision => <option key={revision.revisionId} value={revision.revisionId}>{revision.revisionId}{revision.revisionId === entity.selectedRevision ? ' · ' + t('baseline.selected') : ''}</option>)}</select></label></div></div><div className="document-actions"><button className="secondary-button" onClick={props.toggleChat} aria-pressed={props.chatVisible}><Icon name="chat"/>{t(props.chatVisible ? 'panel.chatHide' : 'panel.chatShow')}</button><button className="primary-button" disabled={busy || !current.writable} onClick={props.startEdit}><Icon name="edit"/>{t('work.edit')}</button></div></header>
    <div className="document-toolbar"><div className="tabs" role="tablist" aria-label={t('inspector.title')}>{tabs.map((value, index) => <button id={'tab-' + value} key={value} role="tab" aria-controls="document-panel" aria-selected={tab === value} tabIndex={focusedTab === value ? 0 : -1} disabled={value === 'edit' && !current.writable} aria-disabled={value === 'edit' && busy} onClick={() => changeTab(value)} onKeyDown={event => { let next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1; if (next < 0) return; event.preventDefault(); if (tabs[next] === 'edit' && !current.writable) next = (next + 1) % tabs.length; setFocusedTab(tabs[next]!); event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus(); }}>{t(value === 'edit' ? 'work.edit' : 'doc.' + value)}{value === 'references' && <span>{links.length}</span>}{value === 'revisions' && <span>{entity.revisions.length}</span>}</button>)}</div>{work && <div className="draft-tools"><button className="text-button" aria-pressed={!props.showWorking} onClick={() => { props.setShowWorking(false); setTab('content'); }}>{t('work.source')}</button><button className="text-button" aria-pressed={props.showWorking} onClick={() => { props.setShowWorking(true); setTab('content'); }}>{t('draft.title')}</button><button className="primary-button small-button" disabled={busy || !dirty} onClick={props.save}><Icon name="save" size={15}/>{t(busy ? 'draft.saving' : 'draft.save')}</button></div>}</div>
    {work && props.showWorking && <div className="working-strip" role="status"><span className={`small-dot ${dirty ? 'amber-dot' : ''}`}/>{t(dirty ? 'draft.unsaved' : 'draft.saved')}<span>{t('work.editHint')}</span></div>}
    {props.conflict && <DraftConflict serverText={props.conflict.text} busy={busy} resolve={props.resolveConflict}/>}
    <div id="document-panel" className="document-content" role="tabpanel" aria-labelledby={'tab-' + tab} tabIndex={0}>
      {tab === 'edit' ? work ? <div className={`editor-layout ${props.editorPreview ? '' : 'editor-only'}`}><div className="editor-column"><PassageEditor key={work.data.runId} draft={work.data} lang={catalog.project.language} disabled={!!props.conflict && busy} ready={!busy && !dirty && !props.conflict} edit={props.edit} pin={props.pin}/><AttachImage draft={work.data} disabled={busy || !!dirty || !!props.conflict} report={props.report}/></div>{props.editorPreview && <section className="live-preview" aria-label={t('work.preview')}><div className="preview-heading"><Icon name="file"/>{t('work.preview')}</div><article lang={catalog.project.language}><Markdown text={work.data.text} images={{ runId: work.data.runId }}/></article></section>}</div> : <div className="empty-state" role="status">{t('work.starting')}</div>
      : tab === 'content' ? <><article lang={catalog.project.language}>{body ? <Markdown images={props.showWorking && work ? { runId: work.data.runId } : { projectId: props.projectId }} text={body} title={current.meta.title}/> : <p className="muted">{t('doc.noBody')}</p>}</article>{state?.record_type === 'definition' ? <section className="state-card"><div className="section-heading"><h2><Icon name="rules"/>{t('doc.properties')}</h2>{initial && <span className="badge">{t('doc.tick', { tick: initial.world_tick })}</span>}</div><table><thead><tr><th>{t('doc.field')}</th><th>{t('doc.value')}</th></tr></thead><tbody>{Object.entries(state.fields).map(([name, spec]) => { const value = initial?.values[name], link = spec.type === 'reference' && value && typeof value === 'object' && !Array.isArray(value) && typeof value['link'] === 'string' ? state.links[value['link']] : undefined; return <tr key={name}><td><code>{name}</code><small>{spec.type}{spec.unit ? ' · ' + spec.unit : ''}</small></td><td lang={catalog.project.language}>{link ? <button className="inline-link" onClick={() => choose(link.target.entity_id, link.target.revision_id)}><Icon name="link" size={14}/>{label(link.target.entity_id, link.target.revision_id)}</button> : value === undefined ? t('doc.unknown') : typeof value === 'string' ? value : <code>{JSON.stringify(value)}</code>}</td></tr>; })}</tbody></table><p className="helper-text">{t('doc.propertiesHint')}</p></section> : state && <section className="state-card"><h2>{t('doc.' + (state.record_type === 'transition' ? 'condition' : state.record_type))}</h2><p className="helper-text">{t('doc.propertiesHint')}</p><details><summary>{t('doc.source')}</summary><pre>{JSON.stringify(state, null, 2)}</pre></details></section>}<details className="source-details"><summary>{t('doc.source')}</summary><code>{current.sourcePath}</code><pre>{JSON.stringify(current.meta, null, 2)}</pre></details></>
      : tab === 'references' ? <><div className="section-heading"><h2>{t('refs.outgoing')}</h2><span className="badge">{links.length}</span></div>{links.length ? links.map(reference => <button className="reference-row" key={reference.reference_id} onClick={() => choose(reference.target.entity_id, reference.target.revision_id)}><Icon name="link"/><strong lang={catalog.project.language}>{label(reference.target.entity_id, reference.target.revision_id)}</strong><span>{t('relation.' + reference.relation, { defaultValue: reference.relation })}</span><code>{reference.target.revision_id}</code><Icon name="chevron"/></button>) : <p className="muted">{t('inspector.noLinks')}</p>}<div className="section-heading separated"><h2>{t('refs.incoming')}</h2><span className="badge">{impacts.length}</span></div>{impacts.length ? impacts.map(value => <div className="impact-path" key={value.source}><button className="inline-link" onClick={() => { const [id, revision] = value.source.split('/'); if (id && revision) choose(id, revision); }}>{label(...value.source.split('/') as [string, string])}<Icon name="arrow"/></button><small>{t('refs.path')}</small><code>{value.path.map(edge => edge.source).concat(current.entityId + '/' + current.revisionId).join(' → ')}</code></div>) : <p className="muted">{t('inspector.noImpact')}</p>}{reverse?.truncated && <p>{t('refs.truncated')}</p>}</>
      : <><h2>{t('revisions.title')}</h2><p className="helper-text">{t('revisions.hint')}</p>{entity.revisions.map(revision => <div className="revision-row" key={revision.revisionId}><span className="revision-dot"/><div><button className="inline-link" lang={catalog.project.language} onClick={() => choose(current.entityId, revision.revisionId)}>{revision.title}</button><code>{revision.revisionId}</code>{revision.parents.length > 0 && <small>{t('revisions.parent', { parents: revision.parents.join(', ') })}</small>}</div>{revision.revisionId === entity.selectedRevision ? <span className="badge badge-green">{t('baseline.selected')}</span> : <button className="secondary-button" onClick={() => { void compare(revision.revisionId); }}>{t('revisions.compare')}</button>}</div>)}{diff && <section className="diff-panel"><h2>{t('revisions.diff')}</h2><h3>{t('revisions.metadata')}</h3><code>{diff.fields.map(field => field.pointer).join(', ')}</code>{diff.body.changed ? <><h3>{t('revisions.removed')}</h3><pre className="diff-removed">{diff.body.hunk.removed.join('\n') || '∅'}</pre><h3>{t('revisions.added')}</h3><pre className="diff-added">{diff.body.hunk.added.join('\n') || '∅'}</pre></> : <p>{t('revisions.same')}</p>}</section>}</>}
      {work && tab === 'edit' && <ManualWorkspace key={work.data.runId} runId={work.data.runId} baselineId={props.baselineId} source={current} text={work.data.text} expectedDigest={work.data.digest} report={props.report} changed={props.changed}/>}
    </div>
  </section>;
}
