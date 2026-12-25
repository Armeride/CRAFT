import type { ProjectSnapshot, SourceFile } from '../../domain/src/model.js';
import { ValidationFailure } from '../../domain/src/model.js';
import type { Reference, Revision, SnapshotTarget } from '../../schema/src/generated.js';
import { fileFailure, newId } from '../../project-fs/src/files.js';
import { prepareChanges } from '../../project-fs/src/changes.js';
import type { ManualResult, ManualRevision } from './manual-contracts.js';

type LocalReference = Omit<Reference, 'target'> & { target: SnapshotTarget | { temporaryId: string } };
export interface BatchDraft {
  temporaryId: string;
  title: string;
  body: string;
  kind?: string;
  references?: LocalReference[];
  extensions?: Revision['extensions'];
  scope?: Revision['scope'];
  tags?: string[];
  images?: { sourcePath: string; alt: string }[];
}
export interface BatchRequest { requestId: string; expectedSnapshot: string; items: BatchDraft[] }
export interface BatchBinding { baselineId: string; source: { entityId: string; revisionId: string } | null }
export interface BatchResult { items: (ManualResult & { temporaryId: string })[] }
type Image = { source: SourceFile; alt: string };
type Render = (value: ManualRevision, images: Image[], ids: SnapshotTarget) => { files: SourceFile[]; result: ManualResult };

// Count the original bytes once per content-addressed PNG, even across distinct source paths.
export function checkImageBudget(groups: readonly (readonly Image[])[], mode: 'batch' | 'single' = 'batch') {
  const limit = (index: number) => mode === 'batch' ? batchFailure(index, 'SOURCE_SIZE_LIMIT')
    : fileFailure('SOURCE_SIZE_LIMIT', 'A proposal supports at most 8 PNGs and 8 MiB of unique image bytes', 'project.yaml');
  const unique = new Set<string>();
  let bytes = 0;
  for (const [index, images] of groups.entries()) {
    if (images.length > 8) throw limit(index);
    for (const { source } of images) {
      if (unique.has(source.digest)) continue;
      unique.add(source.digest);
      bytes += Buffer.byteLength(source.contentBase64, 'base64');
      if (unique.size > 8 || bytes > 8 * 1024 * 1024) throw limit(index);
    }
  }
}

export function batchFailure(index: number, code: string): ValidationFailure {
  return new ValidationFailure([{ code, path: 'project.yaml', pointer: `/items/${String(index)}`,
    severity: 'error', message: 'Invalid batch item', params: { itemIndex: index } }]);
}

function targetsFor(items: BatchDraft[], source: BatchBinding['source']) {
  const targets = new Map<string, SnapshotTarget>();
  items.forEach(({ temporaryId }, index) => {
    if (targets.has(temporaryId)) throw batchFailure(index, 'DUPLICATE_CHANGE');
    targets.set(temporaryId, { entity_id: source?.entityId ?? newId('ent'), revision_id: newId('rev') });
  });
  return targets;
}

function revision(snapshot: ProjectSnapshot, binding: BatchBinding, item: BatchDraft, targets: Map<string, SnapshotTarget>): ManualRevision {
  const { source, baselineId } = binding;
  const entity = source && snapshot.entities.get(source.entityId);
  const parent = source && entity?.revisions.get(source.revisionId)?.meta;
  if (entity && item.kind && entity.value.kind !== item.kind) throw fileFailure('IMMUTABLE_ENTITY_KIND', 'Kind differs from source', entity.path);
  const references = item.references?.map(ref => {
    if (!('temporaryId' in ref.target)) return { ...ref, target: ref.target };
    const target = targets.get(ref.target.temporaryId);
    if (!target) throw fileFailure('REVISION_NOT_FOUND', 'Unknown temporary target', 'project.yaml');
    return { ...ref, target };
  });
  return {
    ...(source ? { entityId: source.entityId, parentRevision: source.revisionId } : { kind: item.kind ?? 'document' }),
    title: item.title, body: item.body, status: 'draft', select: false, baselineId,
    references: references ?? parent?.references ?? [], extensions: item.extensions ?? parent?.extensions ?? {},
    scope: item.scope ?? parent?.scope ?? {}, tags: item.tags ?? parent?.tags ?? [],
  };
}

/** Allocate every ID before resolving references. Nothing is published until the entire candidate validates. */
export function planBatch(snapshot: ProjectSnapshot, binding: BatchBinding, items: BatchDraft[], images: Image[][], render: Render) {
  checkImageBudget(images);
  const targets = targetsFor(items, binding.source);
  const files = new Map<string, SourceFile>(), owners = new Map<string, number>();
  const result: BatchResult = { items: [] };
  items.forEach((item, index) => {
    const ids = targets.get(item.temporaryId);
    if (!ids) throw batchFailure(index, 'REQUEST_INVALID');
    try {
      const proposal = render(revision(snapshot, binding, item, targets), images[index] ?? [], ids);
      for (const file of proposal.files) {
        // The editor previews the last item. Shared images have content-addressed paths.
        if (files.has(file.path) && !file.path.endsWith('/working/ui-draft.md') &&
            !(file.path.startsWith('assets/craft/') && files.get(file.path)?.digest === file.digest)) {
          throw batchFailure(index, 'DUPLICATE_CHANGE');
        }
        files.set(file.path, file);
        owners.set(file.path, index);
      }
      result.items.push({ ...proposal.result, temporaryId: item.temporaryId });
    } catch (error) {
      if (error instanceof ValidationFailure) throw batchFailure(index, error.diagnostics[0]?.code ?? 'REQUEST_INVALID');
      throw error;
    }
  });
  try {
    prepareChanges(snapshot, { expectedSnapshot: snapshot.fingerprint, changes: [...files.values()].map(file => ({
      path: file.path, expectedDigest: snapshot.files.get(file.path)?.digest ?? null,
      content: file.text ?? Buffer.from(file.contentBase64, 'base64'),
    })) });
  } catch (error) {
    if (error instanceof ValidationFailure) {
      const issue = error.diagnostics.find(diagnostic => owners.has(diagnostic.path));
      const index = issue && owners.get(issue.path);
      if (issue && index !== undefined) throw batchFailure(index, issue.code);
    }
    throw error;
  }
  return { files: [...files.values()], result };
}
