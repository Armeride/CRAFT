import { exactRevision, revisionKey, ValidationFailure } from '../../domain/src/model.js';
import type { ProjectSnapshot, SourceFile } from '../../domain/src/model.js';
import { objectFile, rawObject } from '../../project-fs/src/content.js';
import { fileFailure, newId } from '../../project-fs/src/files.js';
import { imageReferences } from '../../project-fs/src/images.js';
import type { Checkpoint, ContextManifest, Proposal, Review, SnapshotTarget, Task } from '../../schema/src/generated.js';

const key = (pin: SnapshotTarget) => revisionKey(pin.entity_id, pin.revision_id);

function blocked(code: string, path: string, target: string): never {
  throw new ValidationFailure([{ code, path, pointer: '', severity: 'error', message: target, params: { target } }]);
}

function ancestor(snapshot: ProjectSnapshot, entityId: string, parent: string, child: string) {
  const pending = [child], seen = new Set<string>();
  for (const id of pending) {
    if (id === parent) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    pending.push(...exactRevision(snapshot, entityId, id).meta.parents);
  }
  return false;
}

// Linear edits may be preserved together. Sibling drafts require a choice.
function checkSibling(children: Map<string, string>, path: string, parent: string, child: string) {
  const previous = children.get(parent);
  if (previous && previous !== child) blocked('PROPOSAL_ALTERNATIVES', path, parent);
  children.set(parent, child);
}

function selections(result: ProjectSnapshot, proposals: Proposal[]) {
  const children = new Map<string, string>();
  const baselines = new Map<string, Map<string, string>>();
  for (const change of proposals.flatMap(proposal => proposal.changes)) {
    const { entity_id: entityId, revision_id: revisionId } = change;
    const revision = exactRevision(result, entityId, revisionId);
    if (change.action === 'add_revision') {
      for (const parent of revision.meta.parents) {
        checkSibling(children, revision.path, revisionKey(entityId, parent), revisionId);
      }
    } else {
      const pins = baselines.get(change.baseline_id) ?? new Map<string, string>();
      const previous = pins.get(entityId);
      if (previous && ancestor(result, entityId, revisionId, previous)) continue;
      if (previous && !ancestor(result, entityId, previous, revisionId)) blocked('PROPOSAL_ALTERNATIVES', revision.path, change.baseline_id + '/' + entityId);
      pins.set(entityId, revisionId);
      baselines.set(change.baseline_id, pins);
    }
  }
  return baselines;
}

function applyPins(path: string, pins: Map<string, string>, selected: Record<string, string>, original: Record<string, string>, previous: SnapshotTarget[]) {
  for (const [entityId, revisionId] of pins) {
    const actual = selected[entityId];
    if (actual === revisionId) continue;
    if (actual !== original[entityId] && !previous.some(pin => pin.entity_id === entityId && pin.revision_id === actual))
      throw fileFailure('INTEGRATION_CONFLICT', 'Target selection changed for ' + entityId, path);
    selected[entityId] = revisionId;
  }
}

function baselineFiles(basis: ProjectSnapshot, target: ProjectSnapshot, result: ProjectSnapshot, proposals: Proposal[], prior: Proposal[]) {
  const files: SourceFile[] = [];
  for (const [id, pins] of selections(result, proposals)) {
    const incoming = result.baselines.get(id);
    if (!incoming) throw fileFailure('BASELINE_NOT_FOUND', 'Unknown baseline', 'baselines/' + id + '.yaml');
    const original = basis.baselines.get(id), current = target.baselines.get(id);
    const previous = prior.flatMap(item => item.changes).filter(change => change.action === 'select_revision' && change.baseline_id === id);
    if (original && !current || !original && current && !previous.length) throw fileFailure('INTEGRATION_CONFLICT', 'Baseline identity changed', incoming.path);
    const selected = { ...current?.value.selected };
    applyPins(incoming.path, pins, selected, original?.value.selected ?? {}, previous);
    const file = objectFile(incoming.path, { ...(current ?? incoming).value, selected });
    if (file.digest !== target.files.get(file.path)?.digest) files.push(file);
  }
  return files;
}

function addFiles(result: ProjectSnapshot, pin: SnapshotTarget, paths: Set<string>, requirePin: (path: string, pin: SnapshotTarget) => void) {
  const { entity_id, revision_id } = pin;
  const record = exactRevision(result, entity_id, revision_id);
  for (const parent of record.meta.parents) requirePin(record.path, { entity_id, revision_id: parent });
  for (const ref of record.references) requirePin(ref.path, ref.value.target);
  paths.add(`entities/${entity_id}/entity.yaml`);
  paths.add(record.path);
  paths.add(record.bodyPath);
  for (const image of imageReferences(record.body)) paths.add(image.path);
}

export function selectionPlan(basis: ProjectSnapshot, target: ProjectSnapshot, result: ProjectSnapshot, task: Task, proposals: Proposal[], prior: Proposal[]) {
  const baselines = baselineFiles(basis, target, result, proposals, prior);
  const paths = new Set<string>(), subjects = new Set<string>();
  const added = new Set(proposals.flatMap(item => item.changes.filter(change => change.action === 'add_revision').map(key)));
  function requirePin(path: string, pin: SnapshotTarget) {
    if (!added.has(key(pin)) && !target.entities.get(pin.entity_id)?.revisions.has(pin.revision_id))
      blocked('PROPOSAL_REQUIRED', path, key(pin));
  }
  for (const proposal of proposals) {
    const path = `tasks/${task.id}/proposals/${proposal.id}.yaml`;
    paths.add(path);
    for (const pin of proposal.input_revisions) requirePin(path, pin);
    for (const change of proposal.changes) {
      subjects.add(key(change));
      requirePin(path, change);
      if (change.action === 'add_revision') addFiles(result, change, paths, requirePin);
    }
  }
  for (const path of result.documents.keys()) {
    if (path.startsWith('reviews/') && subjects.has(key(rawObject<Review>(result.files, path).subject))) paths.add(path);
  }
  return { paths, baselines };
}

// The source checkpoint can contain drafts, notes and manifests from other proposals.
// Preserve a separate checkpoint on the target with only the reviewed outputs and pins.
export function selectionRecords(task: Task, previous: Task | null, result: ProjectSnapshot, proposals: Proposal[], files: SourceFile[], commit: string) {
  const id = newId('cp'), prefix = `tasks/${task.id}/checkpoints/${id}`;
  const outputs = [...new Set([...(previous?.outputs ?? []), ...files.map(file => file.path)])];
  const inputs = new Map<string, ContextManifest['inputs'][number]>();
  for (const pin of proposals.flatMap(proposal => proposal.input_revisions)) {
    const record = exactRevision(result, pin.entity_id, pin.revision_id);
    const file = result.files.get(record.bodyPath);
    if (!file) throw fileFailure('FILE_MISSING', 'Missing proposal input', record.bodyPath);
    inputs.set(key(pin) + '#' + (pin.anchor_id ?? ''), { target: pin, source_path: record.bodyPath, source_digest: file.digest });
  }
  const manifest: ContextManifest = {
    snapshot_token: 'git:' + commit, view: 'working', baseline_id: task.base.baseline_id,
    baseline_fingerprint: task.base.baseline_fingerprint, schema_versions: task.base.schema_versions,
    builder_version: 'integration-1', query: { proposals: proposals.map(item => item.id) }, inputs: [...inputs.values()], skills: task.skills, omissions: [],
  };
  const checkpoint: Checkpoint = {
    id, task_id: task.id, created_at: new Date().toISOString(), summary: '검토한 제안을 통합했다.',
    working_files: outputs, decisions: [], open_questions: [], next_actions: [], input_manifest_path: prefix + '-inputs.yaml',
  };
  files.push(objectFile(checkpoint.input_manifest_path, manifest), objectFile(prefix + '.yaml', checkpoint));
  return { latest_checkpoint: id, outputs };
}
