import { IntegrationChoices, selectionError, selectedProposals } from './IntegrationChoices.js';
import { OutputChecks } from './OutputChecks.js';
import type { OutputRequest } from '../../../packages/tasks/src/output-contracts.js';
import { ProposalReview } from './ProposalReview.js';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ManualInspection, ManualCommand, ManualResult } from '../../../packages/tasks/src/manual-contracts.js';
import type { IntegrationRecord } from '../../../packages/tasks/src/manual-contracts.js';
import type { Catalog, EntityDetail } from '../../server/contracts.js';
import type { QueryEnvelope } from '../../../packages/indexer/src/types.js';
import { useManualEditor } from './manual-editor-store.js';
import { ConflictArtifacts } from './IntegrationRecovery.js';
import { api, runCommand, ApiError, stored, remember } from './api.js';
import type { Draft } from '../../server/contracts.js';
type Inspection = ManualInspection;
interface Form { entityId: string; parentRevision: string; kind: string; title: string; status: string; scope: string; references: string; extensions: string; tags: string }
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const seed = (source?: EntityDetail): Form => ({ entityId: source?.entityId ?? '', parentRevision: source?.revisionId ?? '', kind: source?.kind ?? 'document', title: source?.meta.title ?? '', status: 'draft', scope: pretty(source?.meta.scope ?? {}), references: pretty(source?.meta.references ?? []), extensions: pretty(source?.meta.extensions ?? {}), tags: (source?.meta.tags ?? []).join(', ') });
interface Props { runId: string; baselineId: string; source?: EntityDetail; text: string; expectedDigest: string | null; report: (error: unknown) => void; changed: () => void }
import { ManagedImage } from './ManagedImage.js';

export function ManualWorkspace({ runId, baselineId, source, text, expectedDigest, report, changed }: Props) {
  const { t } = useTranslation(), [inspection, setInspection] = useState<Inspection | null>(null), [catalog, setCatalog] = useState<Catalog | null>(null), [view, setView] = useState<'working' | 'basis'>('working');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [preview, setPreview] = useState<IntegrationRecord | null>(null), [selectedBaseline, setSelectedBaseline] = useState(() => stored('craft.manual-baseline:' + runId) ?? baselineId), [newBaseline, setNewBaseline] = useState(''), [baselineKind, setBaselineKind] = useState<'working' | 'release'>('working'), [baselineScope, setBaselineScope] = useState('{}');
  const { form, setForm, editorState, setEditorState, editorDigest, savedEditor, initialized } = useManualEditor(runId, () => seed(source), report);
  const commandIdentity = useRef<{ payload: string; id: string } | null>(null);
  const baselineIdentity = useRef(crypto.randomUUID());
  useEffect(() => { const id = stored('craft.integration:' + runId); if (id) void api<IntegrationRecord>(`/api/integrations/${id}`).then(value => { if (value.runId === runId) setPreview(value); }).catch(report); }, [runId]);
  useEffect(() => { if (preview) remember('craft.integration:' + runId, preview.id); }, [runId, preview]);
  const workingKey = form.entityId + '/' + form.parentRevision;
  async function refresh() { const value = await api<Inspection>(`/api/runs/${runId}/manual?baselineId=${encodeURIComponent(selectedBaseline)}`); setInspection(value); return value; }
  useEffect(() => { let active = true; void api<Inspection>(`/api/runs/${runId}/manual`).then(value => { if (!active) return; setInspection(value); if (!value.baselines.some(baseline => baseline.id === selectedBaseline)) setSelectedBaseline(value.task.base.baseline_id); if (initialized.current) { if (value.editor.digest !== editorDigest.current && value.editor.text !== savedEditor.current) setEditorState('conflict'); return; } initialized.current = true; editorDigest.current = value.editor.digest; let initial = seed(source); if (value.editor.text) { try { const saved = JSON.parse(value.editor.text) as { version: number; form: Form }; if (saved.version === 1 && Object.keys(initial).every(key => typeof saved.form?.[key as keyof Form] === 'string')) initial = saved.form; } catch { report(Error('EDITOR_DRAFT_INVALID')); } } setForm(initial); savedEditor.current = pretty({ version: 1, form: initial }); setEditorState('saved'); }).catch(report); return () => { active = false; }; }, [runId]);
  // The agent owns the working index until the next terminal task event.
  const running = !!inspection && ['running', 'waiting_for_input', 'cancelling'].includes(inspection.run.status);
  useEffect(() => { if (running || !inspection?.baselines.some(baseline => baseline.id === selectedBaseline)) return; let active = true; void api<QueryEnvelope<Catalog>>(`/api/runs/${runId}/query`, { view, operation: 'catalog', baselineId: view === 'basis' ? inspection.task.base.baseline_id : selectedBaseline }).then(value => { if (active) setCatalog(value.data); }).catch(report); return () => { active = false; }; }, [runId, view, selectedBaseline, inspection?.snapshot, running]);
  useEffect(() => { if (!inspection?.baselines.some(baseline => baseline.id === selectedBaseline)) return; remember('craft.manual-baseline:' + runId, selectedBaseline); void refresh().catch(report); }, [runId, selectedBaseline, inspection !== null]);
  useEffect(() => { let timer: ReturnType<typeof setTimeout> | undefined, active = true; const listener = (event: Event) => { const id = (event as CustomEvent<string>).detail; if (id && id !== runId) return; clearTimeout(timer); timer = setTimeout(() => { void refresh().then(value => { if (active && initialized.current && value.editor.digest !== editorDigest.current && value.editor.text !== savedEditor.current) setEditorState('conflict'); }).catch(report); }, 200); }; window.addEventListener('craft:task-change', listener); return () => { active = false; clearTimeout(timer); window.removeEventListener('craft:task-change', listener); }; }, [runId, selectedBaseline]);
  function update(key: keyof Form, value: string) { setForm(previous => ({ ...previous, [key]: value })); }
  async function selectSource(value: string) { if (!value) { setForm(seed()); return; } const [entityId, revisionId] = value.split('/'); setBusy(true); try { const result = await api<QueryEnvelope<EntityDetail>>(`/api/runs/${runId}/query`, { view: 'working', operation: 'exact', baselineId: selectedBaseline, args: { entityId, revisionId } }); setForm(seed(result.data)); } catch (error) { report(error); } finally { setBusy(false); } }
  async function flush(send: typeof api) {
    const current = await send<Inspection>(`/api/runs/${runId}/manual?baselineId=${encodeURIComponent(selectedBaseline)}`);
    const serialized = pretty({ version: 1, form });
    if (current.editor.digest !== editorDigest.current && current.editor.text !== serialized) { setEditorState('conflict'); throw new ApiError('FILE_CHANGED_EXTERNALLY', {}); }
    if (serialized !== savedEditor.current) {
      if (current.editor.digest !== editorDigest.current) throw new ApiError('FILE_CHANGED_EXTERNALLY', {});
      const editor = await send<{ text: string; digest: string }>(`/api/runs/${runId}/editor`, { text: serialized, expectedDigest: editorDigest.current }, 'PUT'); editorDigest.current = editor.digest; savedEditor.current = serialized; setEditorState('saved');
    }
    const body = await send<Draft>(`/api/runs/${runId}/draft`);
    if (body.text !== text) { if (body.digest !== expectedDigest) throw new ApiError('FILE_CHANGED_EXTERNALLY', {}); await send(`/api/runs/${runId}/draft`, { text, expectedDigest: body.digest }, 'PUT'); }
  }
  async function execute(command: ManualCommand): Promise<ManualResult | null> {
    setBusy(true); setMessage(''); setPreview(null); remember('craft.integration:' + runId, '');
    try { const payload = pretty(command); if (commandIdentity.current?.payload !== payload) commandIdentity.current = { payload, id: crypto.randomUUID() }; const identity = commandIdentity.current.id; const result = await runCommand(runId, async send => { await flush(send); const current = await send<Inspection>(`/api/runs/${runId}/manual?baselineId=${encodeURIComponent(selectedBaseline)}`); return send<ManualResult>(`/api/runs/${runId}/manual`, { expectedSnapshot: current.snapshot, requestId: identity, command }); }); setMessage(t('manual.preserved')); await refresh(); return result; } catch (error) { report(error); return null; } finally { setBusy(false); }
  }
  async function revision() {
    try { const result = await execute({ type: 'revision', value: { ...(form.entityId ? { entityId: form.entityId, parentRevision: form.parentRevision } : { kind: form.kind }), title: form.title, status: form.status as 'draft', scope: JSON.parse(form.scope), references: JSON.parse(form.references), extensions: JSON.parse(form.extensions), tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean), body: text, baselineId: selectedBaseline, select: true } }); if (result?.revisionId && result.entityId) { commandIdentity.current = null; await selectSource(result.entityId + '/' + result.revisionId); } } catch { setMessage(t('manual.jsonInvalid')); }
  }
  async function preserve(action: 'checkpoint' | 'recover') { setBusy(true); try { if (action === 'checkpoint') await runCommand(runId, async send => { await flush(send); await send(`/api/runs/${runId}/preserve`, { action }); }); else await api(`/api/runs/${runId}/preserve`, { action }); await refresh(); setMessage(t('manual.preserved')); } catch (error) { report(error); } finally { setBusy(false); } }
  async function prepareIntegration() {
    if (!inspection) return;
    setBusy(true);
    setPreview(null);
    setMessage('');
    remember('craft.integration:' + runId, '');
    try {
      const record = await runCommand(runId, async send => {
        await flush(send);
        await send(`/api/runs/${runId}/preserve`, { action: 'checkpoint' });
        const current = await send<Inspection>(`/api/runs/${runId}/manual?baselineId=${encodeURIComponent(selectedBaseline)}`);
        setInspection(current);
        const ids = selectedProposals(current);
        if (ids.join() !== selectedProposals(inspection).join()) throw new ApiError('PROPOSAL_SET_CHANGED', {});
        return send<IntegrationRecord>(`/api/runs/${runId}/integrations`, { requestId: crypto.randomUUID(), proposalIds: ids });
      });
      setPreview(record);
    } catch (error) {
      const failure = selectionError(error);
      if (failure) setMessage(t('integration.' + failure.code) + ' ' + failure.target);
      else report(error);
    } finally { setBusy(false); }
  }
  async function integrate() { if (!preview) return; setBusy(true); try { const value = await api<IntegrationRecord>(`/api/integrations/${preview.id}/apply`, { token: preview.token }); setPreview(value); setMessage(t('manual.integrated')); await refresh(); changed(); } catch (error) { report(error); } finally { setBusy(false); } }
  const selectedRevision = catalog?.entities.find(entity => entity.entityId === form.entityId)?.revisions.find(value => value.revisionId === form.parentRevision), node = inspection?.analysis.nodes[workingKey];
  return <section className="manual-workspace"><div className="section-heading"><h2>{t('manual.title')}</h2><label>{t('manual.view')}<select value={view} onChange={event => setView(event.target.value as 'working' | 'basis')}><option value="working">{t('manual.working')}</option><option value="basis">{t('manual.basis')}</option></select></label></div><p className="helper-text">{t(inspection?.integrated ? 'manual.closedHint' : 'manual.hint')}</p>
    <div className="manual-context"><label>{t('baseline.label')}<select value={selectedBaseline} onChange={event => setSelectedBaseline(event.target.value)}>{inspection?.baselines.map(baseline => <option value={baseline.id} key={baseline.id}>{baseline.name}</option>)}</select></label><span role="status">{t('manual.editor.' + editorState)}</span></div>
    {view === 'basis' ? <div className="manual-basis"><h3>{t('manual.basis')}</h3><p>{t('manual.basisHint')}</p>{catalog?.entities.map(entity => <p key={entity.entityId}>{entity.entityId} · {entity.selectedRevision}</p>)}</div> : <>
    {inspection && !running && inspection.proposalRows.length > 0 &&
      <ProposalReview inspection={inspection} baselineId={selectedBaseline}
        disabled={busy || inspection.integrated}
        refresh={refresh} report={report}/>}
    {editorState === 'conflict' && <div className="error-banner"><p>{t('manual.editorConflict')}</p><button className="secondary-button" onClick={() => { void runCommand(runId, async send => { const current = await send<Inspection>(`/api/runs/${runId}/manual?baselineId=${encodeURIComponent(selectedBaseline)}`); const result = await send<{ editor: { text: string; digest: string }; backup: string }>(`/api/runs/${runId}/conflict-resolution`, { resource: 'editor', mode: 'overwrite', localText: pretty({ version: 1, form }), expectedDigest: current.editor.digest }); editorDigest.current = result.editor.digest; savedEditor.current = pretty({ version: 1, form }); setEditorState('saved'); setMessage(t('conflict.editorResolved', { path: result.backup })); report(null); }).catch(report); }}>{t('manual.retryEditor')}</button></div>}
    <fieldset disabled={busy || !initialized.current || inspection?.integrated} className="manual-fields"><legend>{t('manual.revision')}</legend>
      <label>{t('manual.source')}<select value={workingKey === '/' ? '' : workingKey} onChange={event => { void selectSource(event.target.value); }}><option value="">{t('manual.newElement')}</option>{catalog?.entities.flatMap(entity => entity.revisions.map(revision => <option key={entity.entityId + '/' + revision.revisionId} value={entity.entityId + '/' + revision.revisionId}>{revision.title} · {revision.revisionId}</option>))}</select></label>
      {!form.entityId && <label>{t('manual.kind')}<input value={form.kind} onChange={event => update('kind', event.target.value)}/></label>}<label>{t('manual.documentTitle')}<input value={form.title} onChange={event => update('title', event.target.value)}/></label><label>{t('manual.status')}<select value={form.status} onChange={event => update('status', event.target.value)}>{['draft', 'discussing', 'in_review', 'approved', 'deprecated'].map(status => <option key={status} value={status}>{t('status.' + status)}</option>)}</select></label><label>{t('manual.tags')}<input value={form.tags} onChange={event => update('tags', event.target.value)}/></label>
      {(['scope', 'references', 'extensions'] as const).map(key => <label className="manual-json" key={key}>{t('manual.' + key)}<textarea value={form[key]} spellCheck={false} onChange={event => update(key, event.target.value)}/></label>)}
      <button className="primary-button" disabled={!form.title.trim()} onClick={() => { void revision(); }}>{t('manual.createRevision')}</button><p className="helper-text">{t('manual.newRevisionHint')}</p>
    </fieldset>
    {form.entityId && <section className="manual-review"><button className="secondary-button" disabled={busy || inspection?.integrated} onClick={() => { void execute({ type: 'select', baselineId: selectedBaseline, entityId: form.entityId, revisionId: form.parentRevision }); }}>{t('manual.adopt')}</button><h3>{t('manual.review')}</h3><p>{t('manual.reviewHint')}</p><p>{selectedRevision?.title} · {form.parentRevision}</p><p>{t('manual.reviewState')}: {t('manual.review.' + (node?.review ?? 'missing'))}</p><div className="modal-controls">{(['accepted', 'changes_requested', 'rejected'] as const).map(outcome => <button key={outcome} className="secondary-button" disabled={busy || inspection?.integrated} onClick={() => { void execute({ type: 'review', entityId: form.entityId, revisionId: form.parentRevision, outcome }); }}>{t('manual.outcome.' + outcome)}</button>)}</div></section>}
    <details className="manual-baseline"><summary>{t('manual.newBaseline')}</summary><label>{t('manual.baselineName')}<input value={newBaseline} onChange={event => setNewBaseline(event.target.value)}/></label><label>{t('manual.baselineKind')}<select value={baselineKind} onChange={event => setBaselineKind(event.target.value as 'working' | 'release')}><option value="working">{t('manual.working')}</option><option value="release">{t('manual.release')}</option></select></label><label>{t('manual.scope')}<textarea value={baselineScope} onChange={event => setBaselineScope(event.target.value)}/></label><button className="secondary-button" disabled={busy || !newBaseline.trim()} onClick={() => { try { void execute({ type: 'baseline', value: { id: 'baseline_' + baselineIdentity.current, name: newBaseline, kind: baselineKind, scope: JSON.parse(baselineScope), selected: { ...(inspection?.baselines.find(value => value.id === selectedBaseline)?.selected ?? {}) }, closure_policy: 'require_selected_dependencies' } }).then(value => { if (value?.baselineId) { setSelectedBaseline(value.baselineId); baselineIdentity.current = crypto.randomUUID(); } }); } catch { setMessage(t('manual.jsonInvalid')); } }}>{t('manual.newBaseline')}</button></details>
    <section className="manual-validation" tabIndex={0} aria-label={t('manual.validation')}><h3>{t('manual.validation')}</h3>{inspection?.analysis.diagnostics.map((issue, index) => <p key={index}><span className="badge">{t(issue.blocksApproval ? 'diagnostics.blocking' : 'diagnostics.advisory')}</span> {t('diagnostic.' + issue.code, { defaultValue: t('diagnostic.generic', { code: issue.code }) })}<code>{issue.path}</code></p>)}</section>
    {inspection && !running && inspection.proposals.length > 0 &&
      <IntegrationChoices inspection={inspection} busy={busy} choose={(proposalId, disposition) => { void execute({ type: 'disposition', proposalId, disposition }); }}/>}
    <div className="modal-controls"><button className="secondary-button" disabled={busy} onClick={() => { void preserve('checkpoint'); }}>{t('manual.checkpoint')}</button><button className="text-button" disabled={busy} onClick={() => { void preserve('recover'); }}>{t('manual.recover')}</button><button className="primary-button" disabled={busy || running || !inspection || !selectedProposals(inspection).length} onClick={() => { void prepareIntegration(); }}>{t('manual.prepareIntegration')}</button></div>
    {preview && (preview.state === 'applied' || preview.state === 'applying' || (preview.state === 'prepared' && preview.sourceCommit === inspection?.run.headCommit)) && <section className="integration-review"><h3>{t('manual.integrationDiff')}</h3><p>{t('manual.diffHint')}</p><dl><dt>{t('manual.sourceCommit')}</dt><dd><code>{preview.sourceCommit}</code></dd><dt>{t('manual.targetCommit')}</dt><dd><code>{preview.target.commit}</code></dd><dt>{t('manual.diffDigest')}</dt><dd><code>{preview.diffDigest}</code></dd></dl>{preview.advisories?.map(({ baselineId, issue }, index) => <p key={index}><span className="badge">{t('diagnostics.advisory')}</span> {t('diagnostic.' + issue.code, { defaultValue: t('diagnostic.generic', { code: issue.code }) })} <code>{baselineId} · {issue.path}</code></p>)}<pre tabIndex={0} aria-label={t('manual.integrationDiff')}>{preview.diff}</pre>{Array.from(new Set([...preview.diff.matchAll(/^diff --git a\/assets\/craft\/([a-f0-9]{64})\.png /gm)].map(match => match[1]!))).map(pin => <ManagedImage key={pin} scope={{ runId }} digest={pin} alt={t('resume.attachments') + ' ' + pin.slice(0, 8)}/>)}<button className="primary-button" disabled={busy || preview.state === 'applied'} onClick={() => { void integrate(); }}>{t(preview.state === 'applied' ? 'manual.integrated' : 'manual.approveIntegration')}</button></section>}
    <ConflictArtifacts runId={runId} report={report}/>
    </>}{message && <p role="status">{message}</p>}
  </section>;
}

export function NewManualTask({ projectId, baselineId, catalog, open, report }: { projectId: string; baselineId: string; catalog: Catalog | null; open: (id: string) => void; report: (error: unknown) => void }) {
  const [checks, setChecks] = useState<OutputRequest[]>([]);
  const titles = checks.map(item => item.title.normalize('NFC').trim());
  const invalid = titles.includes('') || new Set(titles).size !== titles.length || checks.some(item => item.rule && item.sources.length !== 2);
  const { t } = useTranslation(), [goal, setGoal] = useState(''), [busy, setBusy] = useState(false), [local, setLocal] = useState<{ paths: string[]; token: string; truncated: boolean } | null>(null), [selected, setSelected] = useState<string[]>([]);
  async function create() { setBusy(true); try { const value = await api<{ runId: string }>(`/api/projects/${projectId}/tasks`, { goal: goal.trim() || t('manual.goalDefault'), baselineId, ...(checks.length ? { outputChecks: checks } : {}), ...(selected.length && local ? { includeWorkingPaths: selected, expectedWorkingFingerprint: local.token } : {}) }); open(value.runId); setGoal(''); setChecks([]); } catch (error) { report(error); } finally { setBusy(false); } }
  return <div className="new-manual-task"><label>{t('manual.goal')}<input value={goal} placeholder={t('manual.goalDefault')} onChange={event => setGoal(event.target.value)}/></label><OutputChecks catalog={catalog} items={checks} change={setChecks}/>{invalid && <p role="status">{t("output.invalid")}</p>}<details><summary>{t('manual.localChanges')}</summary><p>{t('manual.localHint')}</p><button className="secondary-button" disabled={busy} onClick={() => { void api<{ paths: string[]; token: string; truncated: boolean }>(`/api/projects/${projectId}/working-changes`).then(value => { setLocal(value); setSelected([]); }).catch(report); }}>{t('common.refresh')}</button>{local?.paths.map(path => <label key={path}><input type="checkbox" checked={selected.includes(path)} onChange={event => setSelected(previous => event.target.checked ? [...previous, path] : previous.filter(value => value !== path))}/>{path}</label>)}{local?.truncated && <p>{t('manual.localTruncated')}</p>}</details><button className="primary-button" disabled={busy || !projectId || invalid} onClick={() => { void create(); }}>{t('manual.newTask')}</button></div>;
}
