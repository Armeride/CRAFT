import { revisionKey, type ProjectSnapshot } from '../../domain/src/model.js';
import { scopesOverlap } from '../../domain/src/validate.js';
import { semanticDigest } from '../../project-fs/src/changes.js';
import { rawObject } from '../../project-fs/src/content.js';
import type { Baseline, ContextInput, ContextManifest, Proposal, Review, SnapshotTarget, Task } from '../../schema/src/generated.js';
import { reviewMatches } from './proposal-review.js';
import type { DecisionRecord, ResumeContext } from './resume-contracts.js';

const key = (pin: SnapshotTarget) => revisionKey(pin.entity_id, pin.revision_id);
const taskPath = (id: string) => 'tasks/' + id + '/task.yaml';
type Candidate = { proposal: Proposal; review: Review };

// Only the proposal that created a revision establishes its provenance. A later
// selection of that pin (possibly in another task) is not another decision.
function candidates(snapshot: ProjectSnapshot, taskId: string) {
  const proposals = new Map<string, Proposal[]>();
  const reviews: Review[] = [];
  for (const path of snapshot.documents.keys()) {
    if (path.startsWith('reviews/')) {
      const review = rawObject<Review>(snapshot.files, path);
      if (review.reviewer.type === 'user') reviews.push(review);
    }
    if (!/^tasks\/[^/]+\/proposals\/[^/]+\.yaml$/.test(path)) continue;
    const proposal = rawObject<Proposal>(snapshot.files, path);
    for (const change of proposal.changes) {
      if (change.action !== 'add_revision') continue;
      const id = key(change);
      proposals.set(id, [...proposals.get(id) ?? [], proposal]);
    }
  }
  const rows = reviews.flatMap(review => (proposals.get(key(review.subject)) ?? []).map(proposal => ({ proposal, review })));
  return rows.sort((a, b) => Number(b.proposal.task_id === taskId) - Number(a.proposal.task_id === taskId) ||
    b.review.created_at.localeCompare(a.review.created_at) || a.review.id.localeCompare(b.review.id) ||
    a.proposal.id.localeCompare(b.proposal.id));
}

// A resumed run can have its own, newer input manifest. Never use that to
// retroactively prove the bytes of the original task's sources.
function originalInputs(snapshot: ProjectSnapshot, task: Task) {
  for (const [path, value] of snapshot.documents) {
    if (!path.startsWith('tasks/' + task.id + '/checkpoints/') ||
        !value || typeof value !== 'object' || !('snapshot_token' in value) ||
        value.snapshot_token !== 'git:' + task.base.commit) continue;
    const manifest = rawObject<ContextManifest>(snapshot.files, path);
    if (manifest.view === 'basis' && manifest.baseline_id === task.base.baseline_id &&
        manifest.baseline_fingerprint === task.base.baseline_fingerprint) {
      return new Map(manifest.inputs.map(input => [key(input.target), input]));
    }
  }
  return new Map<string, ContextInput>();
}

function selectionMatches(baseline: Baseline, input: ContextInput, subject: SnapshotTarget) {
  const { entity_id, revision_id } = input.target;
  const selected = baseline.selected[entity_id];
  return selected === revision_id || (subject.entity_id === entity_id && selected === subject.revision_id);
}

function sourceMatches(snapshot: ProjectSnapshot, input: ContextInput, baseline: Baseline) {
  const { entity_id, revision_id } = input.target;
  const source = snapshot.entities.get(entity_id)?.revisions.get(revision_id);
  if (!source?.writable || !scopesOverlap(source.meta.scope, baseline.scope)) return false;
  const origin = source.meta.extensions['craft.import'];
  if (origin && (typeof origin['source_path'] !== 'string' || typeof origin['source_digest'] !== 'string' ||
      snapshot.files.get(origin['source_path'])?.digest !== origin['source_digest'])) return false;
  return source.bodyPath === input.source_path && snapshot.files.get(source.bodyPath)?.digest === input.source_digest &&
    semanticDigest(snapshot, entity_id, revision_id) === input.semantic_digest;
}

interface Comparison {
  working: ProjectSnapshot;
  target: ProjectSnapshot;
  baselineId: string;
  inputs: Map<string, Map<string, ContextInput>>;
}

function evidence(context: Comparison, candidate: Candidate, pins: string[], integrated: boolean): DecisionRecord['evidence'] {
  const { working, target, baselineId, inputs } = context;
  const { review, proposal } = candidate;
  const owner = rawObject<Task>(working.files, taskPath(proposal.task_id));
  const local = working.baselines.get(baselineId)?.value;
  const current = target.baselines.get(baselineId)?.value;
  const record = working.entities.get(review.subject.entity_id)?.revisions.get(review.subject.revision_id);
  if (!local || !current || owner.base.baseline_id !== baselineId || proposal.base_commit !== owner.base.commit ||
      proposal.expected_baseline_fingerprint !== owner.base.baseline_fingerprint) return 'baseline';
  if (!record || !scopesOverlap(record.meta.scope, local.scope) || !scopesOverlap(record.meta.scope, current.scope) ||
      !reviewMatches(working, review, local) || !reviewMatches(working, review, current)) return 'subject';
  const published = target.entities.get(review.subject.entity_id)?.revisions.has(review.subject.revision_id);
  if ((integrated || published) && !reviewMatches(target, review, current)) return 'subject';
  if (!pins.length) return 'missing';
  const known = inputs.get(owner.id) ?? originalInputs(working, owner);
  inputs.set(owner.id, known);
  for (const pin of pins) {
    const input = known.get(pin);
    if (!input?.semantic_digest) return 'missing';
    if (!sourceMatches(working, input, local) || !sourceMatches(target, input, current)) return 'source';
    if (!selectionMatches(local, input, review.subject) || !selectionMatches(current, input, review.subject)) return 'selection';
  }
  return 'matched';
}

function describe(context: Comparison, candidate: Candidate): DecisionRecord {
  const { working, target, baselineId } = context;
  const { proposal, review } = candidate;
  const { entity_id: entityId, revision_id: revisionId } = review.subject;
  const record = working.entities.get(entityId)?.revisions.get(revisionId);
  const pins = [...new Set([
    ...proposal.input_revisions.map(key),
    ...record?.meta.parents.map(parent => revisionKey(entityId, parent)) ?? [],
    ...record?.references.map(reference => key(reference.value.target)) ?? [],
  ])];
  const path = taskPath(proposal.task_id);
  const integrated = target.files.has(path) && rawObject<Task>(target.files, path).consumed_proposals.includes(proposal.id);
  return {
    taskId: proposal.task_id, proposalId: proposal.id, reviewId: review.id,
    reviewedAt: review.created_at, outcome: review.outcome, entityId, revisionId,
    title: record?.meta.title.slice(0, 160) ?? '', integrated,
    workingRevision: working.baselines.get(baselineId)?.value.selected[entityId] ?? null,
    targetRevision: target.baselines.get(baselineId)?.value.selected[entityId] ?? null,
    evidence: evidence(context, candidate, pins, integrated),
    sources: pins.slice(0, 6), omittedSources: Math.max(0, pins.length - 6),
  };
}

export function decisionHistory(working: ProjectSnapshot, task: Task, getTarget: () => Promise<ProjectSnapshot>): Promise<ResumeContext['decisionHistory']> {
  const entries = candidates(working, task.id);
  if (!entries.length) return Promise.resolve({ rows: [], omitted: 0 });
  return getTarget().then(target => {
    const context: Comparison = { working, target, baselineId: task.base.baseline_id, inputs: new Map() };
    const rows = entries.slice(0, 20).map(entry => describe(context, entry));
    return { rows, omitted: entries.length - rows.length };
  });
}
