import { canonicalJson } from "../../domain/src/canonical.js";
import { type SectionIndex, pointCount } from "../../indexer/src/sections.js";
import { fileFailure, hash } from "../../project-fs/src/files.js";
import type { DraftRead } from "../../tasks/src/section-contracts.js";
import type { ReadEvidence } from "../../tasks/src/review-history.js";
export type { ReadEvidence } from "../../tasks/src/review-history.js";
import type { ContextInputs } from "./brief.js";
import { serializeToolResult } from "./metrics.js";

type Pair = { entityId: string; revisionId: string };
export interface SectionRequest {
  target: "source" | "draft" | "baseline" | Pair;
  view?: "working" | "basis";
  terms?: string[];
  anchor?: string;
  range?: { start: number; end: number };
  expectedSnapshot?: string;
  cursor?: string;
}

const fail = (code: string) => fileFailure(code, "Cannot read the requested sections", "project.yaml");

function targets({ execution, files }: ContextInputs, request: SectionRequest): (Pair | "draft")[] {
  if (request.target === "source") {
    if (!execution.source) throw fail("REVISION_NOT_FOUND");
    return [execution.source];
  }
  if (request.target !== "baseline") return [request.target];
  if (!request.terms || request.range) throw fail("REQUEST_INVALID");
  const baseline = files.baselines.get(execution.baselineId);
  if (!baseline) throw fail("BASELINE_MISSING");
  return Object.entries(baseline.value.selected).sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([entityId, revisionId]) => ({ entityId, revisionId }));
}

function documentFile({ working, files, taskId }: ContextInputs, target: Pair | "draft") {
  if (target === "draft") {
    const file = working.files.get("tasks/" + taskId + "/working/ui-draft.md");
    if (file?.text === undefined) throw fail("DRAFT_NOT_FOUND");
    return { text: file.text, digest: file.digest };
  }
  const revision = files.entities.get(target.entityId)?.revisions.get(target.revisionId);
  const file = revision && files.files.get(revision.bodyPath);
  if (!revision || !file) throw fail("REVISION_NOT_FOUND");
  return { text: revision.body, digest: file.digest };
}

function* candidates(inputs: ContextInputs, index: SectionIndex, request: SectionRequest, first: number, offset: number) {
  const documents = targets(inputs, request);
  for (const [number, target] of documents.entries()) {
    if (number < first) continue;
    const { text, digest: bodyDigest } = documentFile(inputs, target);
    if (request.range && (request.range.start >= request.range.end || request.range.end > pointCount(text)))
      throw fail("REQUEST_INVALID");
    for (const row of index.find(bodyDigest, text, request, number === first ? offset : 0)) {
      const evidence: ReadEvidence = { target, bodyDigest, start: row.start, end: row.end, digest: hash(row.text) };
      yield { number, evidence, data: { ...row, ...evidence } };
    }
  }
}

const limit = 12;
const budget = 32 * 1024;

function resolvePage(inputs: ContextInputs, args: SectionRequest) {
  const { working, execution, snapshotToken, view, taskId, basisCommit } = inputs;
  if (args.expectedSnapshot !== undefined && args.expectedSnapshot !== working.fingerprint) throw fail("BASE_CHANGED");
  const { cursor, ...request } = args;
  const base = {
    taskId, runId: execution.runId, basisCommit, baselineId: execution.baselineId, view, snapshotToken,
    workingFingerprint: working.fingerprint, unit: "codePoint",
  };
  const binding = hash(canonicalJson([execution.id, base, request]));
  const cursorAt = (doc: number, start: number) => {
    const location = String(doc) + "." + String(start);
    return location + "." + hash(binding + "." + location);
  };
  const [doc, offset] = (cursor ?? "0.0").split(".");
  if (cursor !== undefined && cursor !== cursorAt(Number(doc), Number(offset))) throw fail("BASE_CHANGED");
  return { doc: Number(doc), offset: Number(offset), request, cursorAt, base };
}

// Only one complete, explicit, unfiltered draft read proves what the proposed edit replaces.
function completeDraftRange(inputs: ContextInputs, args: SectionRequest, text: string): DraftRead | undefined {
  if (args.target !== "draft" || !args.range || args.terms || args.anchor || args.cursor) return;
  const file = documentFile(inputs, "draft");
  return { ...args.range, digest: hash(text), bodyDigest: file.digest, workingFingerprint: inputs.working.fingerprint };
}

function pageCandidates(found: ReturnType<typeof candidates>) {
  const items = [];
  for (const item of found) {
    items.push(item);
    if (items.length > limit) break;
  }

  return items;
}

export function readSections(inputs: ContextInputs, index: SectionIndex, args: SectionRequest) {
  const { doc, offset, request, cursorAt, base } = resolvePage(inputs, args);
  const items = pageCandidates(candidates(inputs, index, request, doc, offset));
  for (let count = Math.min(limit, items.length); count >= 0; count--) {
    if (count === 0 && items.length) break;
    const next = items[count];
    const page = items.slice(0, count);
    const draftRange = next ? undefined : completeDraftRange(inputs, args, page.map(item => item.data.text).join(""));
    const result = {
      ...(draftRange ? { rangeDigest: draftRange.digest } : {}),
      ...base, sections: page.map(item => item.data),
      ...(next ? { omitted: {
        reason: count === limit ? "section_limit" : "byte_budget",
        next: { tool: "context.read", arguments: { ...request, cursor: cursorAt(next.number, next.evidence.start) } },
      } } : {}),
    };
    if (Buffer.byteLength(serializeToolResult(result)) <= budget)
      return { result, evidence: page.map(item => item.evidence), draftRange };
  }
  throw fail("CONTEXT_LIMIT");
}
