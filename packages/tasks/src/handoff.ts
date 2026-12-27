import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ProjectSnapshot } from '../../domain/src/model.js';
import { revisionKey } from '../../domain/src/model.js';
import { scopesOverlap } from '../../domain/src/validate.js';
import { semanticDigest } from '../../project-fs/src/changes.js';
import { rawObject } from '../../project-fs/src/content.js';
import { fileFailure, hash, newId } from '../../project-fs/src/files.js';
import type { Task } from '../../schema/src/generated.js';
import { readDisposition, taskProposals } from './dispositions.js';
import type { FollowUp, FollowUpCommand, Handoff, Passage, Preview, SourceChoice } from './handoff-contracts.js';
import type { Target } from './section-contracts.js';
import type { TaskService } from './service.js';

const filename = 'handoff.json';
const pathFor = (taskId: string) => 'tasks/' + taskId + '/working/' + filename;
const invalid = (code = 'REQUEST_INVALID') => fileFailure(code, 'Invalid handoff request', 'project.yaml');
const key = (item: Target) => revisionKey(item.entityId, item.revisionId);
const identifier = { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,255}$' };
const offset = { type: 'integer', minimum: 0, maximum: 100_000_000 };
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const text = { type: 'string', minLength: 1, maxLength: 600 };
const fields = { entityId: identifier, revisionId: identifier, start: offset, end: offset, digest };
function object(properties: Record<string, object>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const common = { checkpointId: identifier, expectedDigest: { anyOf: [digest, { type: 'null' }] } };
export const followUpSchema = { oneOf: [
  object({ ...common, action: { const: 'add' }, passage: object(fields), text }),
  object({ ...common, action: { enum: ['resolve', 'reopen'] }, id: identifier }),
] };
export const previewSchema = object({ entityId: identifier, revisionId: identifier, start: offset, end: offset });
const limit = 30;
const validator = new Ajv2020();
const validCommand = validator.compile<FollowUpCommand>(followUpSchema);
const valid = validator.compile<{ version: 1; taskId: string; requests: FollowUp[] }>(object({
  version: { const: 1 }, taskId: identifier, requests: { type: 'array', maxItems: limit, items: object({
    ...fields, checkpointId: identifier, id: identifier, text, state: { enum: ['open', 'resolved'] },
  }) },
}));

function safeText(value: string) {
  return !!value.trim() && !/Bearer\s+\S|\bsk-[\w-]{8,}|(?:password|api[_-]?key|token)\s*[:=]\s*\S/i.test(value);
}

function read(snapshot: ProjectSnapshot, task: Task) {
  const path = pathFor(task.id);
  const file = snapshot.files.get(path);
  if (!file) return { digest: null, requests: [] };
  const data = rawObject<unknown>(snapshot.files, path);
  if (!valid(data) || data.taskId !== task.id || !task.outputs.includes(path) ||
      new Set(data.requests.map(row => row.id)).size !== data.requests.length ||
      data.requests.some(row => !safeText(row.text) || row.start >= row.end || row.end - row.start > 2000 ||
        !snapshot.files.has('tasks/' + task.id + '/checkpoints/' + row.checkpointId + '.yaml'))) throw invalid();
  return { digest: file.digest, requests: data.requests };
}

function proposed(snapshot: ProjectSnapshot, task: Task) {
  return taskProposals(snapshot, task.id).flatMap(proposal => proposal.changes
    .filter(change => change.action === 'add_revision' || change.baseline_id === task.base.baseline_id)
    .map(change => ({ entityId: change.entity_id, revisionId: change.revision_id, proposalId: proposal.id })));
}

function record(snapshot: ProjectSnapshot, task: Task, pin: Target) {
  const baseline = snapshot.baselines.get(task.base.baseline_id)?.value;
  const source = snapshot.entities.get(pin.entityId)?.revisions.get(pin.revisionId);
  if (baseline && source?.writable && scopesOverlap(source.meta.scope, baseline.scope)) return source;
  return undefined;
}

function targets(snapshot: ProjectSnapshot, task: Task) {
  const selected = snapshot.baselines.get(task.base.baseline_id)?.value.selected ?? {};
  const pins = new Map<string, Target>();
  for (const [entityId, revisionId] of Object.entries(selected)) pins.set(revisionKey(entityId, revisionId), { entityId, revisionId });
  for (const pin of proposed(snapshot, task)) pins.set(key(pin), pin);
  return pins;
}

export function sources(snapshot: ProjectSnapshot, task: Task): SourceChoice[] {
  return [...targets(snapshot, task).values()].flatMap(({ entityId, revisionId }) => {
    const row = record(snapshot, task, { entityId, revisionId });
    return row?.body ? [{ entityId, revisionId, title: row.meta.title, length: Array.from(row.body).length }] : [];
  });
}

// Semantic normalization alone cannot pin offsets across line-ending changes.
function fingerprint(snapshot: ProjectSnapshot, pin: Target) {
  const row = snapshot.entities.get(pin.entityId)?.revisions.get(pin.revisionId);
  if (!row?.writable) throw invalid('REVISION_NOT_FOUND');
  return hash(semanticDigest(snapshot, pin.entityId, pin.revisionId) + hash(row.body));
}

export function preview(snapshot: ProjectSnapshot, task: Task, pin: Omit<Passage, 'digest'>): Preview {
  const { entityId, revisionId, start, end } = pin;
  const row = record(snapshot, task, pin);
  if (!row || !targets(snapshot, task).has(key(pin))) throw invalid('REVISION_NOT_FOUND');
  const body = Array.from(row.body);
  if (start < 0 || start >= end || end - start > 2000 || end > body.length) throw invalid();
  return { passage: { entityId, revisionId, start, end, digest: fingerprint(snapshot, pin) },
    excerpt: body.slice(start, end).join('') };
}

function evidence(working: ProjectSnapshot, target: ProjectSnapshot, task: Task, row: FollowUp, available: Set<string>,
  changed: Set<string>): 'current' | 'missing' | 'changed' {
  if (!record(working, task, row) || !available.has(key(row))) return 'missing';
  if (changed.has(row.entityId) || fingerprint(working, row) !== row.digest) return 'changed';
  if (target.entities.get(row.entityId)?.revisions.has(row.revisionId) &&
      (!record(target, task, row) || fingerprint(target, row) !== row.digest)) return 'changed';
  return 'current';
}

export async function handoff(working: ProjectSnapshot, task: Task, getTarget: () => Promise<ProjectSnapshot>,
  changed: Set<string>): Promise<Handoff> {
  const saved = read(working, task);
  const pins = proposed(working, task);
  const prefix = 'tasks/' + task.id + '/working/agent-request-';
  const unfinished = task.outputs.filter(path => path.startsWith(prefix) && working.files.has(path) &&
    !working.files.has(path.replace('/agent-request-', '/agent-result-'))).map(path => path.slice(prefix.length, -5));
  const result: Handoff = { digest: saved.digest, requests: [], proposals: [], omitted: 0, unfinished };
  if (!saved.requests.length && !pins.length) return result;
  const target = await getTarget();
  const available = new Set(targets(working, task).keys());
  result.requests = saved.requests.map(row => ({ ...row, evidence: evidence(working, target, task, row, available, changed) }));
  const path = 'tasks/' + task.id + '/task.yaml';
  const consumed = new Set(task.consumed_proposals);
  if (target.files.has(path)) for (const id of rawObject<Task>(target.files, path).consumed_proposals) consumed.add(id);
  const seen = new Set<string>();
  for (const pin of pins) {
    const status = consumed.has(pin.proposalId) ? 'integrated' : readDisposition(working, task.id, pin.proposalId);
    const identity = pin.proposalId + '/' + key(pin);
    if (status === 'include' || seen.has(identity)) continue;
    seen.add(identity);
    result.proposals.push({ ...pin, status });
  }
  result.proposals.sort((a, b) => Number(a.status === 'integrated') - Number(b.status === 'integrated'));
  result.omitted = result.proposals.splice(30).length;
  return result;
}

function transition(snapshot: ProjectSnapshot, task: Task, requests: FollowUp[], command: FollowUpCommand) {
  if (command.action === 'add') {
    if (!safeText(command.text) || requests.length >= limit) throw invalid();
    const { passage } = preview(snapshot, task, command.passage);
    if (passage.digest !== command.passage.digest) throw invalid('BASE_CHANGED');
    requests.push({ ...passage, id: newId('follow'), checkpointId: task.latest_checkpoint,
      text: command.text.trim(), state: 'open' });
    return;
  }
  const row = requests.find(item => item.id === command.id);
  const state = command.action === 'resolve' ? 'resolved' : 'open';
  if (!row || row.state === state) throw invalid();
  row.state = state;
}

export async function changeFollowUp(tasks: TaskService, runId: string, command: FollowUpCommand) {
  if (!validCommand(command)) throw invalid();
  await tasks.withExecution(runId, async () => {
    const { run } = await tasks.run(runId);
    const snapshot = await tasks.project(runId);
    const task = rawObject<Task>(snapshot.files, 'tasks/' + run.taskId + '/task.yaml');
    const saved = read(snapshot, task);
    if (saved.digest !== command.expectedDigest || task.latest_checkpoint !== command.checkpointId) throw invalid('BASE_CHANGED');
    transition(snapshot, task, saved.requests, command);
    await tasks.saveDraft(runId, filename, JSON.stringify({ version: 1, taskId: task.id, requests: saved.requests }), saved.digest);
    await tasks.checkpoint(runId, 'paused', 'Follow-up requests preserved.');
  });
}
