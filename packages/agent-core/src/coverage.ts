import { canonicalJson } from "../../domain/src/canonical.js";
import type { ProjectSnapshot } from "../../domain/src/model.js";
import { pointCount } from "../../indexer/src/sections.js";
import { fileFailure, hash } from "../../project-fs/src/files.js";
import type { ContextInputs } from "./brief.js";
import { reportPage } from "./reports.js";
import type { ReviewReceipt } from "../../tasks/src/review-history.js";
import type { ReadEvidence } from "./section-read.js";

type Span = { start: number; end: number };
type Target = ReadEvidence["target"];
const key = (target: Target) => target === "draft" ? target : target.entityId + "/" + target.revisionId;

function merge(ranges: ReadEvidence[]) {
  const result: Span[] = [];
  for (const { start, end } of ranges.toSorted((a, b) => a.start - b.start)) {
    const previous = result.at(-1);
    if (previous && previous.end >= start) previous.end = Math.max(previous.end, end);
    else result.push({ start, end });
  }
  return result;
}

function gaps(read: Span[], start: number, end: number) {
  const missing: Span[] = [];
  let offset = start;
  for (const range of read) {
    if (range.start >= end) break;
    if (range.start > offset) missing.push({ start: offset, end: range.start });
    offset = Math.max(offset, range.end);
  }
  if (offset < end) missing.push({ start: offset, end });
  return missing;
}

export function fullRead(target: Target, bodyDigest: string, text: string): ReadEvidence {
  return { target, bodyDigest, start: 0, end: pointCount(text), digest: hash(text) };
}

export function fullRevisionReads(files: ProjectSnapshot, targets: { entityId: string; revisionId: string; sourceDigest: string }[]) {
  return targets.map(({ entityId, revisionId, sourceDigest }) => {
    const record = files.entities.get(entityId)?.revisions.get(revisionId);
    if (!record) throw fileFailure("SOURCE_CHANGED", "Missing read target", "project.yaml");
    return fullRead({ entityId, revisionId }, sourceDigest, record.body);
  });
}

class DocumentReview {
  readonly read: ReadEvidence[] = [];
  readonly required = new Map<string, ReadEvidence>();
  constructor(readonly target: Target, readonly bodyDigest: string, readonly text: string) {}

  describe() {
    const length = pointCount(this.text);
    const points = this.read.length || this.required.size ? Array.from(this.text) : [];
    const current = (item: ReadEvidence) => item.bodyDigest === this.bodyDigest &&
      item.start < item.end && item.end <= length && item.digest === hash(points.slice(item.start, item.end).join(""));
    const read = merge(this.read.filter(current));
    const unread = gaps(read, 0, length);
    const required = [...this.required.values()].map(item => ({
      start: item.start, end: item.end, digest: item.digest,
      unread: current(item) ? gaps(read, item.start, item.end) : null,
    }));
    return { target: this.target, bodyDigest: this.bodyDigest, length, read, unread, required };
  }
}

function documents(inputs: ContextInputs) {
  const { files, execution, taskId, working } = inputs;
  const baseline = files.baselines.get(execution.baselineId);
  if (!baseline) throw fileFailure("BASELINE_MISSING", "Missing baseline", "project.yaml");
  const selected = Object.entries(baseline.value.selected).map(([entityId, revisionId]) => ({ entityId, revisionId }));
  if (execution.source) selected.push(execution.source);
  const docs = new Map<string, DocumentReview>();
  for (const target of selected.toSorted((a, b) => key(a).localeCompare(key(b), "en"))) {
    const record = files.entities.get(target.entityId)?.revisions.get(target.revisionId);
    const body = record && files.files.get(record.bodyPath);
    if (!record || !body) throw fileFailure("SOURCE_CHANGED", "Missing baseline source", baseline.path);
    docs.set(key(target), new DocumentReview(target, body.digest, record.body));
  }
  const draft = working.files.get("tasks/" + taskId + "/working/ui-draft.md");
  if (draft?.text !== undefined) docs.set("draft", new DocumentReview("draft", draft.digest, draft.text));
  return { docs, baselineFingerprint: files.files.get(baseline.path)?.digest };
}

const bodyTools = new Set(["context-read", "exact", "exact-many", "catalog"]);
function collect(docs: Map<string, DocumentReview>, receipt: ReviewReceipt) {
  if (bodyTools.has(receipt.tool)) {
    for (const item of receipt.sections ?? []) docs.get(key(item.target))?.read.push(item);
  }
  if (receipt.tool !== "context-select" || !receipt.selection) return 0;
  const { required, omitted } = receipt.selection;
  let missing = omitted.required + omitted.missing.length + omitted.moreMissing;
  for (const item of required) {
    const doc = docs.get(key(item.target));
    if (doc) doc.required.set(canonicalJson([item.start, item.end, item.digest]), item);
    else missing++;
  }
  return missing;
}

export function reviewCoverage(inputs: ContextInputs, receipts: ReviewReceipt[]) {
  const { docs, baselineFingerprint } = documents(inputs);
  let missing = 0;
  for (const receipt of receipts) {
    if (receipt.perspective !== undefined || receipt.view !== inputs.view || receipt.baselineFingerprint !== baselineFingerprint) continue;
    missing += collect(docs, receipt);
  }
  const rows = Array.from(docs.values(), doc => doc.describe());
  return { rows, missing };
}

export function coveragePage(inputs: ContextInputs, receipts: ReviewReceipt[], cursor: unknown) {
  const { rows, missing } = reviewCoverage(inputs, receipts);
  const required = rows.flatMap(row => row.required);
  const unreadRequired = required.filter(row => row.unread === null || row.unread.length > 0).length;
  return reportPage({
    tool: "context.coverage", executionId: inputs.execution.id, view: inputs.view,
    snapshotToken: inputs.snapshotToken, cursor,
  }, {
    unit: "codePoint", basisCommit: inputs.basisCommit, baselineId: inputs.execution.baselineId,
    workingFingerprint: inputs.working.fingerprint, coverageDigest: hash(canonicalJson(rows)),
    documents: rows.length, empty: rows.filter(row => row.length === 0).length,
    unreadDocuments: rows.filter(row => row.unread.length > 0).length,
    required: required.length, unreadRequired, missing,
  }, rows);
}
