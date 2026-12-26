import { importLocations } from './import-map.js';
import { reviewCovers, reverseReferences, type BaselineAnalysis } from '../../domain/src/analysis.js';
import { revisionDiff } from '../../domain/src/diff.js';
import { exactRevision, revisionKey, type ProjectSnapshot, type RevisionRecord } from '../../domain/src/model.js';
import { dependencyManifestDigest, semanticDigest } from '../../project-fs/src/changes.js';
import { rawObject } from '../../project-fs/src/content.js';
import { fileFailure, fingerprint } from '../../project-fs/src/files.js';
import type { Baseline, Proposal, Review, SnapshotTarget } from '../../schema/src/generated.js';
import type { ProposalDetail, ProposalRow, ProposalSource } from './manual-contracts.js';

const key = (target: SnapshotTarget) => revisionKey(target.entity_id, target.revision_id);
const lookup = (snapshot: ProjectSnapshot, target: SnapshotTarget) => exactRevision(snapshot, target.entity_id, target.revision_id);
const invalid = () => fileFailure('REQUEST_INVALID', 'Unknown proposal change', 'project.yaml');

// Draft autosaves do not alter a pinned revision. The write still checks the complete snapshot.
export function reviewSnapshot(snapshot: ProjectSnapshot, taskId: string) {
  const files = new Map(snapshot.files);
  for (const name of ['ui-draft.md', 'ui-editor.json', 'ui-requests.json'])
    files.delete('tasks/' + taskId + '/working/' + name);
  return fingerprint(files);
}

function source(snapshot: ProjectSnapshot, target: SnapshotTarget, role: ProposalSource['role']): ProposalSource {
  const { meta, bodyPath, path: metaPath } = lookup(snapshot, target);
  const bodyDigest = snapshot.files.get(bodyPath)?.digest;
  const sourceDigest = snapshot.files.get(metaPath)?.digest;
  if (!bodyDigest || !sourceDigest) throw invalid();
  const origin = meta.extensions['craft.import'];
  const path = origin?.['source_path'], commit = origin?.['source_commit'], digest = origin?.['source_digest'];
  const imported = typeof path === 'string' && typeof commit === 'string' && typeof digest === 'string' ? { path, commit, digest } : undefined;
  const document = imported && importLocations(snapshot.files, target, imported, bodyDigest);
  return {
    key: key(target), title: meta.title, role, bodyDigest, sourceDigest,
    ...(target.anchor_id ? { anchor: target.anchor_id } : {}),
    ...(imported ? { imported: { ...imported, ...(document ? { document } : {}) } } : {}),
  };
}

function sources(snapshot: ProjectSnapshot, inputs: SnapshotTarget[], record: RevisionRecord) {
  const { meta } = record;
  const result = meta.parents.map(revision_id => source(snapshot, { entity_id: meta.entity_id, revision_id }, 'parent'));
  const seen = new Set(result.map(item => item.key));
  for (const input of inputs) {
    const identity = key(input) + (input.anchor_id ? '#' + input.anchor_id : '');
    if (key(input) === key(meta) || seen.has(identity)) continue;
    seen.add(identity);
    result.push(source(snapshot, input, 'input'));
  }
  for (const { value } of record.references)
    result.push({ ...source(snapshot, value.target, value.relation), reference: value });
  return result;
}

// An add and a selection of that same revision share one row. Keep every distinct target.
export function proposalRows(snapshot: ProjectSnapshot, proposals: Proposal[]): ProposalRow[] {
  return proposals.flatMap(proposal => {
    const rows = new Map<string, ProposalRow>();
    // A new baseline lists all its selected pins as inputs. They are not sources of one another.
    const inputs = proposal.changes.some(change => change.action === 'add_revision') ? proposal.input_revisions.map(key) : [];
    proposal.changes.forEach((change, index) => {
      const id = key(change);
      let row = rows.get(id);
      if (!row) {
        const record = lookup(snapshot, change);
        const pins = [
          ...record.meta.parents.map(parent => revisionKey(change.entity_id, parent)),
          ...inputs.filter(pin => pin !== id),
          ...record.references.map(ref => key(ref.value.target)),
        ];
        row = { proposalId: proposal.id, change: index, key: id, title: record.meta.title,
          added: false, selections: [], sources: [...new Set(pins)] };
        rows.set(id, row);
      }
      if (change.action === 'select_revision') row.selections.push(change.baseline_id);
      else row.added = true;
    });
    return [...rows.values()];
  });
}

export function reviewMatches(snapshot: ProjectSnapshot, review: Review, baseline: Baseline) {
  const { entity_id, revision_id } = review.subject;
  try {
    const { scope } = lookup(snapshot, review.subject).meta;
    return review.reviewer.type === 'user' && review.semantic_model_version === 1 &&
      reviewCovers(review.scope, scope, baseline.scope) &&
      review.subject_semantic_digest === semanticDigest(snapshot, entity_id, revision_id) &&
      review.dependency_manifest_digest === dependencyManifestDigest(snapshot, entity_id, revision_id);
  } catch {
    // Unknown semantic models cannot establish whether a decision still applies.
    return false;
  }
}

function decisions(snapshot: ProjectSnapshot, record: RevisionRecord, baseline: Baseline) {
  const result: ProposalDetail['decisions'] = [];
  for (const path of snapshot.documents.keys()) {
    if (!path.startsWith('reviews/')) continue;
    const review = rawObject<Review>(snapshot.files, path);
    if (key(review.subject) !== key(record.meta)) continue;
    result.push({ review, current: reviewMatches(snapshot, review, baseline) });
  }
  return result.sort((a, b) => b.review.created_at.localeCompare(a.review.created_at));
}

function impact(snapshot: ProjectSnapshot, baseline: Baseline, target: SnapshotTarget) {
  const reverse = reverseReferences(snapshot, baseline.id, target, { includeHistory: true });
  return {
    target: key(target), truncated: reverse.truncated,
    paths: reverse.results.map(({ source: id, path }) => {
      const [entity, revision] = id.split('/');
      return { source: id, relations: path.map(edge => edge.reference.relation),
        selected: !!entity && !!revision && baseline.selected[entity] === revision };
    }),
  };
}

export function inspectProposal(snapshot: ProjectSnapshot, taskId: string, proposalId: string,
  query: { change: number; baselineId: string; parent?: number },
  analyze: (snapshot: ProjectSnapshot, baselineId: string) => BaselineAnalysis): ProposalDetail {
  const path = 'tasks/' + taskId + '/proposals/' + proposalId + '.yaml';
  if (!snapshot.documents.has(path)) throw invalid();
  const proposal = rawObject<Proposal>(snapshot.files, path);
  if (proposal.id !== proposalId || proposal.task_id !== taskId) throw invalid();
  const row = proposalRows(snapshot, [proposal]).find(item => item.change === query.change);
  const change = proposal.changes[query.change];
  const base = snapshot.baselines.get(query.baselineId);
  if (!row || !change || !base) throw invalid();
  const { entity_id, revision_id } = change;
  const target = { entity_id, revision_id };
  const record = lookup(snapshot, target);
  const parents = record.meta.parents.map(id => ({ entity_id, revision_id: id }));
  const parent = parents[query.parent ?? 0];
  if (query.parent !== undefined && !parent) throw invalid();
  const baseline = base.value;
  // Evaluate this candidate in isolation. Never change the actual baseline or editor.
  const selected = { ...baseline.selected, [entity_id]: revision_id };
  const baselines = new Map(snapshot.baselines).set(baseline.id, { ...base, value: { ...baseline, selected } });
  const analysis = analyze({ ...snapshot, baselines }, baseline.id);
  return {
    row, target, baseCommit: proposal.base_commit, selected: baseline.selected[entity_id] === revision_id,
    body: record.body, meta: record.meta, sources: sources(snapshot, row.added ? proposal.input_revisions : [], record),
    diff: parent ? revisionDiff(lookup(snapshot, parent), record) : null,
    diagnostics: analysis.diagnostics.filter(issue => issue.path === record.path || issue.path === record.bodyPath),
    decisions: decisions(snapshot, record, baseline),
    impacts: [target, ...parents].map(pin => impact(snapshot, baseline, pin)),
  };
}
