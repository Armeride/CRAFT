import { Ajv2020 } from 'ajv/dist/2020.js';
import { canonicalJson } from '../../domain/src/canonical.js';
import { revisionKey, type ProjectSnapshot, type RevisionRecord } from '../../domain/src/model.js';
import { scopesOverlap } from '../../domain/src/validate.js';
import { semanticDigest } from '../../project-fs/src/changes.js';
import { fileFailure, hash } from '../../project-fs/src/files.js';
import type { Task } from '../../schema/src/generated.js';
import { readDisposition, taskProposals } from './dispositions.js';
import { checkpointReviews, type ReviewReceipt } from './review-history.js';
import type { Target } from './section-contracts.js';

import type { OutputRequest, OutputReport, OutputRow, Calculation, SourceStatus } from './output-contracts.js';
export type { OutputRequest } from './output-contracts.js';

interface SavedRequest extends OutputRequest { digests: string[] }

export const outputPrefix = 'craft.output.v1 ';
const id = { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,255}$' };
export const outputRequestSchema = {
  type: 'object', additionalProperties: false, required: ['title', 'sources'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    sources: { type: 'array', maxItems: 8, uniqueItems: true, items: {
      type: 'object', additionalProperties: false, required: ['entityId', 'revisionId'],
      properties: { entityId: id, revisionId: id },
    } },
    rule: { type: 'string', minLength: 1, maxLength: 80 },
  },
};
const validator = new Ajv2020();
const request = validator.compile<OutputRequest>(outputRequestSchema);
const saved = validator.compile<SavedRequest>({ ...outputRequestSchema, required: ['title', 'sources', 'digests'],
  properties: { ...outputRequestSchema.properties, digests: { type: 'array', maxItems: 8,
    items: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } });
const invalid = () => fileFailure('REQUEST_INVALID', 'Invalid output requirements', 'project.yaml');
const normalize = (title: string) => title.trim().normalize('NFC');
const pin = (target: Target) => revisionKey(target.entityId, target.revisionId);

function selected(snapshot: ProjectSnapshot, baselineId: string, target: Target) {
  const baseline = snapshot.baselines.get(baselineId)?.value;
  const record = snapshot.entities.get(target.entityId)?.revisions.get(target.revisionId);
  if (baseline?.selected[target.entityId] !== target.revisionId || !record?.writable ||
      record.meta.status === 'deprecated' || !scopesOverlap(record.meta.scope, baseline.scope)) return undefined;
  return record;
}

export function outputCriteria(snapshot: ProjectSnapshot, baselineId: string, requests: OutputRequest[]) {
  const titles = new Set<string>();
  if (requests.length > 12) throw invalid();
  return requests.map(item => {
    if (!request(item)) throw invalid();
    const title = normalize(item.title);
    if (!title || titles.has(title)) throw invalid();
    titles.add(title);
    const digests = item.sources.map(target => {
      if (!selected(snapshot, baselineId, target)) throw invalid();
      return semanticDigest(snapshot, target.entityId, target.revisionId);
    });
    return outputPrefix + canonicalJson({ ...item, title, digests });
  });
}

export function outputRequests(task: Task) {
  return task.acceptance.filter(line => line.startsWith(outputPrefix)).map(line => {
    let item: unknown;
    try { item = JSON.parse(line.slice(outputPrefix.length)); } catch { throw invalid(); }
    if (!saved(item) || item.sources.length !== item.digests.length) throw invalid();
    return item;
  });
}

// Only actual author reads of the pinned bytes count. Assemble adjacent or
// overlapping sections in code points, never counting a search hit as a read.
function readFully(receipts: ReviewReceipt[], target: Target, record: RevisionRecord) {
  const body = Array.from(record.body), digest = hash(record.body);
  const sections = receipts.flatMap(receipt => receipt.sections ?? [])
    .filter(part => part.target !== 'draft' && pin(part.target) === pin(target) && part.bodyDigest === digest)
    .sort((a, b) => a.start - b.start);
  let end = 0;
  for (const part of sections) {
    if (part.start > end) break;
    if (part.end > end && part.end <= body.length && hash(body.slice(part.start, part.end).join('')) === part.digest) end = part.end;
  }
  return end > 0 && end === body.length;
}

function linked(output: RevisionRecord, source: Target) {
  return (output.meta.entity_id === source.entityId && output.meta.parents.includes(source.revisionId)) ||
    output.references.some(({ value }) => revisionKey(value.target.entity_id, value.target.revision_id) === pin(source));
}

function points(record: RevisionRecord, field: string) {
  const parameters = record.meta.extensions['game_design']?.['parameters'];
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) return undefined;
  const quantity = parameters[field];
  if (!quantity || typeof quantity !== 'object' || Array.isArray(quantity) ||
      quantity['unit'] !== 'points' || quantity['value_type'] !== 'integer') return undefined;
  const amount = quantity['value'];
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0 ? amount : undefined;
}

function calculate(snapshot: ProjectSnapshot, rule: string | undefined, output: RevisionRecord | undefined,
  inputs: (RevisionRecord | undefined)[]): Calculation {
  if (!rule) return { state: 'none' };
  const unknown: Calculation = { state: 'unverified' };
  if (rule !== 'remaining-points-v1' || !output || inputs.length !== 2) return unknown;
  const [action, pool] = inputs;
  if (!action || !pool || snapshot.entities.get(action.meta.entity_id)?.value.kind !== 'game.rule' ||
      snapshot.entities.get(pool.meta.entity_id)?.value.kind !== 'game.parameter' ||
      !scopesOverlap(action.meta.scope, pool.meta.scope) || !scopesOverlap(output.meta.scope, action.meta.scope) ||
      !scopesOverlap(output.meta.scope, pool.meta.scope) ||
      !action.references.some(({ value }) => value.relation === 'depends_on' &&
        value.target.entity_id === pool.meta.entity_id && value.target.revision_id === pool.meta.revision_id)) return unknown;
  const capacity = points(pool, 'capacity'), cost = points(action, 'cost');
  const lines = output.body.split(/\r?\n/).filter(line => /^remaining_points\b/.test(line.trim()));
  const match = lines.length === 1 && /^remaining_points = (-?\d+) points$/.exec(lines[0]?.trim() ?? '');
  if (capacity === undefined || cost === undefined || !match) return unknown;
  const actual = Number(match[1]), expected = capacity - cost;
  if (!Number.isSafeInteger(actual)) return unknown;
  return { state: actual === expected ? 'match' : 'mismatch', expected, actual };
}

interface Context {
  task: Task;
  working: ProjectSnapshot;
  target: ProjectSnapshot;
  receipts: ReviewReceipt[];
}

function sourceRecord(context: Context, source: Target, digest: string | undefined) {
  const { task, working, target } = context;
  const local = selected(working, task.base.baseline_id, source);
  const current = selected(target, task.base.baseline_id, source);
  if (!local || !current || [working, target].some(snapshot =>
    semanticDigest(snapshot, source.entityId, source.revisionId) !== digest)) return undefined;
  return local;
}

function candidates(snapshot: ProjectSnapshot, task: Task) {
  return taskProposals(snapshot, task.id).flatMap(proposal => {
    if (proposal.base_commit !== task.base.commit || proposal.expected_baseline_fingerprint !== task.base.baseline_fingerprint ||
        readDisposition(snapshot, task.id, proposal.id) !== 'include') return [];
    return proposal.changes.flatMap(change => {
      if (change.action !== 'add_revision') return [];
      const record = snapshot.entities.get(change.entity_id)?.revisions.get(change.revision_id);
      if (!record?.writable || !record.body.trim()) return [];
      return [{ proposalId: proposal.id, pin: revisionKey(change.entity_id, change.revision_id), record }];
    });
  });
}

function inspect(context: Context, item: SavedRequest, proposals: ReturnType<typeof candidates>): OutputRow {
  const matches = proposals.filter(({ record }) => normalize(record.meta.title) === item.title);
  const output = matches.length === 1 ? matches[0]?.record : undefined;
  const inputs = item.sources.map((source, index) => sourceRecord(context, source, item.digests[index]));
  const sources = item.sources.map((source, index) => {
    const record = inputs[index];
    let state: SourceStatus = 'changed';
    if (record) {
      if (!output || !linked(output, source)) state = 'unlinked';
      else state = readFully(context.receipts, source, record) ? 'read' : 'unread';
    }
    return { ...source, state };
  });
  const absent = matches.length ? 'ambiguous' : 'missing';
  return {
    title: item.title, state: output ? 'present' : absent,
    candidates: matches.map(({ proposalId, pin }) => ({ proposalId, pin })), sources,
    ...(item.rule ? { rule: item.rule } : {}), calculation: calculate(context.working, item.rule, output, inputs),
  };
}

export function checkOutputs(task: Task, working: ProjectSnapshot, committed: ProjectSnapshot, target: ProjectSnapshot,
  requests: SavedRequest[]): OutputReport {
  const receipts = checkpointReviews(committed, task.id, null).filter(receipt =>
    receipt.baselineFingerprint === task.base.baseline_fingerprint &&
    ['context-read', 'exact', 'exact-many', 'catalog'].includes(receipt.tool));
  const proposals = candidates(working, task);
  const rows = requests.map(item => inspect({ task, working, target, receipts }, item, proposals));
  const unresolved = rows.filter(row => row.state !== 'present' || row.sources.some(source => source.state !== 'read') ||
    ['unverified', 'mismatch'].includes(row.calculation.state)).length;
  const prefixPath = 'tasks/' + task.id + '/working/agent-';
  const used = task.outputs.some(path => path.startsWith(prefixPath + 'request-') && isRepair(committed.files.get(path)?.text));
  const attempted = task.outputs.some(path => path.startsWith(prefixPath + 'result-') && committed.files.has(path));
  const repair = unresolved && attempted ? 'available' : 'none';
  return { rows, unresolved, repair: used ? 'used' : repair };
}

function isRepair(text?: string) {
  if (!text) return false;
  try {
    const value: unknown = JSON.parse(text);
    return !!value && typeof value === 'object' && 'repairOutputs' in value && value.repairOutputs === true;
  } catch { return false; }
}
