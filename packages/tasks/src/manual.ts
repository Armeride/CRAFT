import { dispositionPath, readDisposition, taskProposals } from './dispositions.js';
import { proposalRows, inspectProposal, reviewSnapshot } from './proposal-review.js';
import { canonicalJson } from '../../domain/src/canonical.js';
import { analyzeProject } from '../../domain/src/analysis.js';
import type { ProjectSnapshot, SourceFile } from '../../domain/src/model.js';
import type { Revision, Baseline, Proposal, Task, Review, Checkpoint } from '../../schema/src/generated.js';
import { semanticDigest, dependencyManifestDigest, prepareChanges, sourceFromChange } from '../../project-fs/src/changes.js';
import { objectFile, textFile, rawObject } from '../../project-fs/src/content.js';
import { hash, newId, fileFailure } from '../../project-fs/src/files.js';
import { appendImageReference } from '../../project-fs/src/images.js';
import { getRegistration } from './projects.js';
import { loadCommittedProject } from '../../project-fs/src/git-baseline.js';
import { TaskService } from './service.js';
import { planSectionEdits } from './section-edits.js';
import type { BoundSelection, DraftRead, EditRequest } from './section-contracts.js';
import { checkImageBudget, planBatch } from './agent-batch.js';
import type { BatchBinding, BatchRequest, BatchResult } from './agent-batch.js';

import type { ManualCommand, ManualResult, ManualInspection } from './manual-contracts.js';
export type { ManualCommand, ManualResult, ManualRevision, ManualInspection } from './manual-contracts.js';
export const analysisOf = (snapshot: ProjectSnapshot, baselineId: string) => analyzeProject(snapshot, baselineId, { semantic: (entity, revision) => semanticDigest(snapshot, entity, revision), dependency: (entity, revision) => dependencyManifestDigest(snapshot, entity, revision) });
function proposalFile(snapshot: ProjectSnapshot, task: Task, changes: Proposal['changes'], inputs: Proposal['input_revisions']) {
  const proposal: Proposal = { id: newId('proposal'), task_id: task.id, base_commit: task.base.commit, expected_baseline_fingerprint: task.base.baseline_fingerprint, input_revisions: inputs, changes };
  return { proposal, file: objectFile(`tasks/${task.id}/proposals/${proposal.id}.yaml`, proposal) };
}
interface AgentImage { source: SourceFile; alt: string }

function commandFiles(snapshot: ProjectSnapshot, task: Task, command: ManualCommand, agentId?: string, images: readonly AgentImage[] = [], allocated?: { entity_id: string; revision_id: string }): { files: SourceFile[]; result: ManualResult } {
  const files: SourceFile[] = [];
  if (command.type === 'disposition') {
    const { proposalId, disposition } = command;
    if (!snapshot.files.has(`tasks/${task.id}/proposals/${proposalId}.yaml`)) throw fileFailure('PROPOSAL_SET_CHANGED', 'Unknown proposal', 'project.yaml');
    return { files: [objectFile(dispositionPath(task.id, proposalId), { version: 1, disposition })], result: { proposalId } };
  }
  if (command.type === 'revision') {
    const input = command.value, entityId = input.entityId ?? allocated?.entity_id ?? newId('ent'), revisionId = allocated?.revision_id ?? newId('rev'), entity = snapshot.entities.get(entityId), parent = input.parentRevision ? entity?.revisions.get(input.parentRevision) : undefined;
    if (input.entityId && (!entity || !parent?.writable)) throw fileFailure('REVISION_NOT_FOUND', 'Editable source revision is required', 'project.yaml');
    if (!snapshot.baselines.has(input.baselineId)) throw fileFailure('BASELINE_NOT_FOUND', 'Baseline is required', 'project.yaml');
    const meta: Revision = { ...(parent?.meta ?? {}), entity_id: entityId, revision_id: revisionId, parents: input.parentRevision ? [input.parentRevision] : [], title: input.title, status: input.status, scope: input.scope, references: input.references, extensions: input.extensions, tags: input.tags, body_path: 'content.md', created_at: new Date().toISOString(), created_by: { type: agentId ? 'agent' : 'user', id: agentId ?? 'local-user', task_id: task.id } };
    let body = input.body;
    const imagePaths = new Set<string>();
    for (const { source, alt } of images) {
      const path = `assets/craft/${source.digest}.png`;
      if (!imagePaths.has(path) && snapshot.files.get(path)?.digest !== source.digest) {
        files.push(sourceFromChange(path, Buffer.from(source.contentBase64, 'base64')));
      }
      imagePaths.add(path);
      body = appendImageReference(body, alt, path);
    }
    if (images.length && body.length > 300000) throw fileFailure('SOURCE_SIZE_LIMIT', 'Attached images exceed the supported body limit', 'project.yaml');
    if (agentId) files.push(textFile(`tasks/${task.id}/working/ui-draft.md`, body));
    if (!entity) files.push(objectFile(`entities/${entityId}/entity.yaml`, { id: entityId, kind: input.kind ?? 'document' }));
    files.push(objectFile(`entities/${entityId}/revisions/${revisionId}/meta.yaml`, meta), textFile(`entities/${entityId}/revisions/${revisionId}/content.md`, body));
    const changes: Proposal['changes'] = [{ action: 'add_revision', entity_id: entityId, revision_id: revisionId }];
    if (input.select) { const baseline = structuredClone(snapshot.baselines.get(input.baselineId)!.value); baseline.selected[entityId] = revisionId; files.push(objectFile(`baselines/${baseline.id}.yaml`, baseline)); changes.push({ action: 'select_revision', baseline_id: baseline.id, entity_id: entityId, revision_id: revisionId }); }
    const proposal = proposalFile(snapshot, task, changes, input.parentRevision ? [{ entity_id: entityId, revision_id: input.parentRevision }] : []); files.push(proposal.file);
    return { files, result: { entityId, revisionId, proposalId: proposal.proposal.id, baselineId: input.baselineId, ...(imagePaths.size ? { imagePaths: [...imagePaths] } : {}) } };
  }
  if (command.type === 'review') {
    const record = snapshot.entities.get(command.entityId)?.revisions.get(command.revisionId);
    if (!record?.writable) throw fileFailure('REVISION_NOT_FOUND', 'Review subject is unavailable', 'project.yaml');
    const review: Review = { id: newId('review'), subject: { entity_id: command.entityId, revision_id: command.revisionId }, semantic_model_version: 1, subject_semantic_digest: semanticDigest(snapshot, command.entityId, command.revisionId), dependency_manifest_digest: dependencyManifestDigest(snapshot, command.entityId, command.revisionId), scope: record.meta.scope, outcome: command.outcome, reviewer: { type: 'user', id: 'local-user' }, created_at: new Date().toISOString() };
    return { files: [objectFile(`reviews/${review.id}.yaml`, review)], result: { reviewId: review.id } };
  }
  if (command.type === 'baseline') {
    if (snapshot.baselines.has(command.value.id)) throw fileFailure('BASELINE_EXISTS', 'Create a new baseline identity', 'project.yaml');
    const changes: Proposal['changes'] = Object.entries(command.value.selected).map(([entity_id, revision_id]) => ({ action: 'select_revision', baseline_id: command.value.id, entity_id, revision_id }));
    if (changes.length) { const proposal = proposalFile(snapshot, task, changes, Object.entries(command.value.selected).map(([entity_id, revision_id]) => ({ entity_id, revision_id }))); return { files: [objectFile(`baselines/${command.value.id}.yaml`, command.value), proposal.file], result: { baselineId: command.value.id, proposalId: proposal.proposal.id } }; }
    return { files: [objectFile(`baselines/${command.value.id}.yaml`, command.value)], result: { baselineId: command.value.id } };
  }
  const baseline = structuredClone(snapshot.baselines.get(command.baselineId)?.value);
  if (!baseline) throw fileFailure('BASELINE_NOT_FOUND', 'Baseline is required', 'project.yaml');
  baseline.selected[command.entityId] = command.revisionId;
  const proposal = proposalFile(snapshot, task, [{ action: 'select_revision', baseline_id: baseline.id, entity_id: command.entityId, revision_id: command.revisionId }], [{ entity_id: command.entityId, revision_id: command.revisionId }]);
  return { files: [objectFile(`baselines/${baseline.id}.yaml`, baseline), proposal.file], result: { baselineId: baseline.id, proposalId: proposal.proposal.id } };
}
export class ManualService {
  readonly tasks: TaskService;
  constructor(readonly appData: string) { this.tasks = new TaskService(appData); }
  private async consumed(registrationId: string, task: Task, proposals: Proposal[]) {
    const ids = new Set(task.consumed_proposals);
    if (proposals.length) {
      const registration = await getRegistration(this.appData, registrationId);
      const target = await loadCommittedProject(registration.root, 'HEAD');
      const path = `tasks/${task.id}/task.yaml`;
      if (target.files.has(path)) for (const id of rawObject<Task>(target.files, path).consumed_proposals) ids.add(id);
    }
    return ids;
  }
  private async assertPending(registrationId: string, task: Task, snapshot: ProjectSnapshot, proposalId?: string) {
    const proposals = taskProposals(snapshot, task.id);
    const consumed = await this.consumed(registrationId, task, proposals);
    if (proposalId && consumed.has(proposalId)) throw fileFailure('PROPOSAL_ALREADY_CONSUMED', 'Proposal was already integrated', 'project.yaml');
    if (proposals.length && proposals.every(item => consumed.has(item.id))) throw fileFailure('TASK_ALREADY_INTEGRATED', 'Start a new task for further changes', 'project.yaml');
  }
  async inspect(runId: string, baselineId?: string) {
    const { run } = await this.tasks.run(runId), snapshot = await this.tasks.project(runId), task = rawObject<Task>(snapshot.files, `tasks/${run.taskId}/task.yaml`), baseline = baselineId ?? task.base.baseline_id;
    const editor = snapshot.files.get(`tasks/${run.taskId}/working/ui-editor.json`);
    const proposals = taskProposals(snapshot, task.id);
    const consumed = await this.consumed(run.registrationId, task, proposals);
    const dispositions: ManualInspection['dispositions'] = {};
    for (const { id } of proposals) dispositions[id] = consumed.has(id) ? 'integrated' : readDisposition(snapshot, task.id, id);
    return { reviewSnapshot: reviewSnapshot(snapshot, task.id), proposalRows: proposalRows(snapshot, proposals), dispositions, integrated: proposals.length > 0 && proposals.every(item => consumed.has(item.id)), editor: { text: editor?.text ?? '', digest: editor?.digest ?? null }, run, snapshot: snapshot.fingerprint, task, baselines: [...snapshot.baselines.values()].map(value => value.value), proposals, reviews: [...snapshot.documents].filter(([path]) => path.startsWith('reviews/')).map(([, value]) => value as Review), analysis: analysisOf(snapshot, baseline) };
  }
  async proposal(runId: string, proposalId: string, query: { snapshot: string; change: number; baselineId: string; parent?: number }) {
    const { run } = await this.tasks.run(runId);
    const snapshot = await this.tasks.project(runId);
    if (reviewSnapshot(snapshot, run.taskId) !== query.snapshot) throw fileFailure('BASE_CHANGED', 'Refresh the proposal list', 'project.yaml');
    return inspectProposal(snapshot, run.taskId, proposalId, query, analysisOf);
  }
  async executeAgentBatch(runId: string, request: BatchRequest, binding: BatchBinding, agentId: NonNullable<Checkpoint['provider_hint']>['type'], images: AgentImage[][]): Promise<BatchResult> {
    const { requestId, expectedSnapshot, items } = request;
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(requestId) || !items.length || items.length > 32) {
      throw fileFailure('REQUEST_INVALID', 'Expected a UUID and 1–32 drafts', 'project.yaml');
    }
    const digest = hash(canonicalJson({ agentId, binding, items, images: images.map(group => group.map(image => image.source.digest)) }));
    return this.tasks.edit<BatchResult>(runId, expectedSnapshot, async (snapshot, run) => {
      const path = `tasks/${run.taskId}/working/ui-operation-${requestId}.json`;
      if (snapshot.files.has(path)) {
        const saved = rawObject<{ version: number; digest: string; result: BatchResult }>(snapshot.files, path);
        if (saved.version !== 1 || saved.digest !== digest) throw fileFailure('REQUEST_ID_REUSED', 'Batch request changed', path);
        return { files: [], result: saved.result };
      }
      if (snapshot.fingerprint !== expectedSnapshot) throw fileFailure('BASE_CHANGED', 'Stale batch snapshot', 'project.yaml');
      const task = rawObject<Task>(snapshot.files, `tasks/${run.taskId}/task.yaml`);
      await this.assertPending(run.registrationId, task, snapshot);
      const batch = planBatch(snapshot, binding, items, images, (value, attachments, ids) =>
        commandFiles(snapshot, task, { type: 'revision', value }, agentId, attachments, ids));
      return { files: [...batch.files, objectFile(path, { version: 1, digest, result: batch.result })], result: batch.result };
    }, agentId);
  }
  async executeAgent(runId: string, expectedSnapshot: string, requestId: string, command: ManualCommand, agentId: NonNullable<Checkpoint['provider_hint']>['type'], images: readonly AgentImage[] = []): Promise<ManualResult> {
    if (command.type !== 'revision' || command.value.status !== 'draft' || command.value.select) throw fileFailure('AGENT_WRITE_FORBIDDEN', 'Agent changes must be unselected draft revisions', 'project.yaml');
    return this.execute(runId, expectedSnapshot, requestId, command, agentId, images);
  }
  async executeSectionEdits(runId: string, request: EditRequest, selection: BoundSelection, reads: readonly DraftRead[],
    agentId: NonNullable<Checkpoint['provider_hint']>['type']): Promise<ManualResult> {
    const digest = hash(canonicalJson({ type: 'section-edits', agentId, selection, request }));
    return this.applyCommand(runId, request.expectedSnapshot, request.requestId, digest, (snapshot, task) => ({
      type: 'revision', value: planSectionEdits(snapshot, task.id, task.base.baseline_id, selection, request, reads),
    }), agentId, []);
  }
  async execute(runId: string, expectedSnapshot: string, requestId: string, command: ManualCommand, agentId?: NonNullable<Checkpoint['provider_hint']>['type'], images: readonly AgentImage[] = []): Promise<ManualResult> {
    const inputs = images.map(({ source, alt }) => ({ path: source.path, digest: source.digest, alt }));
    const digest = hash(canonicalJson(agentId ? { agentId, command, ...(inputs.length ? { images: inputs } : {}) } : command));
    return this.applyCommand(runId, expectedSnapshot, requestId, digest, () => command, agentId, images);
  }
  private async applyCommand(runId: string, expectedSnapshot: string, requestId: string, digest: string,
    build: (snapshot: ProjectSnapshot, task: Task) => ManualCommand,
    agentId: NonNullable<Checkpoint['provider_hint']>['type'] | undefined, images: readonly AgentImage[]): Promise<ManualResult> {
    if (!/^[a-f0-9-]{36}$/.test(requestId)) throw fileFailure('REQUEST_INVALID', 'A request UUID is required', 'project.yaml');
    return this.tasks.edit(runId, expectedSnapshot, async (snapshot, run) => {
      const path = `tasks/${run.taskId}/working/ui-operation-${requestId}.json`, existing = snapshot.files.get(path);
      if (existing) { const record = rawObject<{ version: number; digest: string; result: ManualResult }>(snapshot.files, path); if (record.version !== 1 || record.digest !== digest) throw fileFailure('REQUEST_ID_REUSED', 'Request identity has different content', path); return { files: [], result: record.result }; }
      const task = rawObject<Task>(snapshot.files, `tasks/${run.taskId}/task.yaml`);
      const command = build(snapshot, task);
      checkImageBudget([images], 'single');
      await this.assertPending(run.registrationId, task, snapshot, command.type === 'disposition' ? command.proposalId : undefined);
      const value = commandFiles(snapshot, task, command, agentId, images);
      prepareChanges(snapshot, { expectedSnapshot: snapshot.fingerprint, changes: value.files.map(file => ({ path: file.path, expectedDigest: snapshot.files.get(file.path)?.digest ?? null, content: file.text ?? Buffer.from(file.contentBase64, 'base64') })) });
      return { files: [...value.files, objectFile(path, { version: 1, digest, result: value.result })], result: value.result };
    }, agentId);
  }
}
