import { pointCount } from "../../indexer/src/sections.js";
import type { ProjectSnapshot } from "../../domain/src/model.js";
import { fileFailure, hash } from "../../project-fs/src/files.js";
import type { AgentExecution } from "./contracts.js";
import { serializeToolResult } from "./metrics.js";

const budget = 8 * 1024;
export interface ContextInputs {
  execution: Pick<AgentExecution, "id" | "source" | "baselineId" | "runId" | "selection">;
  taskId: string;
  basisCommit: string;
  view: "basis" | "working";
  snapshotToken: string;
  files: ProjectSnapshot;
  working: ProjectSnapshot;
}

function previousPoint(text: string, end: number) {
  const last = text.charCodeAt(end - 1);
  return end - (last >= 0xdc00 && last <= 0xdfff ? 2 : 1);
}

// Scan valid UTF-8 text without allocating two arrays of every character.
function changedRange(before: string, after: string) {
  let start = 0, offset = 0;
  for (const point of before) {
    if (!after.startsWith(point, offset)) break;
    start++;
    offset += point.length;
  }
  let a = before.length, b = after.length;
  while (a > offset && b > offset) {
    const left = previousPoint(before, a), right = previousPoint(after, b);
    if (before.codePointAt(left) !== after.codePointAt(right)) break;
    a = left;
    b = right;
  }
  return { unit: "codePoint", start, sourceEnd: pointCount(before, a), draftEnd: pointCount(after, b) };
}

function describeBodies({ execution, files, taskId, working }: ContextInputs) {
  const pair = execution.source;
  const revision = pair && files.entities.get(pair.entityId)?.revisions.get(pair.revisionId);
  const body = revision && files.files.get(revision.bodyPath);
  if (pair && !body) throw fileFailure("REVISION_NOT_FOUND", "Bound revision is unavailable", "project.yaml");
  const draft = working.files.get(`tasks/${taskId}/working/ui-draft.md`);
  let comparison = "unavailable";
  if (body && draft) comparison = body.digest === draft.digest ? "identical" : "changed";
  return {
    source: body ? { ...pair, digest: body.digest, bodyOmitted: true } : null,
    draft: draft ? {
      state: draft.text === "" ? "empty" : "present", digest: draft.digest, bodyOmitted: true,
      comparison,
      ...(comparison === "changed" && revision && draft.text !== undefined
        ? { range: changedRange(revision.body, draft.text) } : {}),
    } : { state: "absent", comparison },
  };
}

function kindCounts(files: ProjectSnapshot, baselineId: string) {
  const baseline = files.baselines.get(baselineId);
  if (!baseline) throw fileFailure("BASELINE_MISSING", "Missing baseline", "project.yaml");
  const counts = new Map<string, number>();
  for (const id of Object.keys(baseline.value.selected)) {
    const kind = files.entities.get(id)?.value.kind;
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

export function buildBrief(inputs: ContextInputs, args: Record<string, unknown>) {
  const { execution, taskId, view, files, working, basisCommit, snapshotToken } = inputs;
  if (args["expectedSnapshot"] !== undefined && args["expectedSnapshot"] !== working.fingerprint)
    throw fileFailure("BASE_CHANGED", "Refresh the working fingerprint", "project.yaml");
  const base = {
    mode: "brief", taskId, runId: execution.runId, basisCommit, view, snapshotToken,
    baselineId: execution.baselineId, perspective: "author", workingFingerprint: working.fingerprint,
    selection: execution.selection ? {
      unit: "codePoint", start: execution.selection.start, end: execution.selection.end,
      draftDigest: execution.selection.draftDigest,
    } : null, ...describeBodies(inputs),
    nextTools: execution.source ? ["context.read", "context.coverage", "knowledge.search", "entity.get", "references.reverse", "context.build"] : ["context.read", "context.coverage", "knowledge.search", "entity.getMany", "context.build"],
  };
  const extensions = Object.entries(working.project.extensions);
  const counts = execution.source ? [] : Object.entries(kindCounts(files, execution.baselineId));
  const total = extensions.length + counts.length;
  const cursorAt = (offset: number) => String(offset) + "." + hash(JSON.stringify([execution.id, base, offset]));
  const cursor = args["cursor"];
  const start = typeof cursor === "string" ? Number(cursor.split(".")[0]) : 0;
  if (cursor !== undefined && (start < 1 || start >= total || cursor !== cursorAt(start)))
    throw fileFailure("BASE_CHANGED", "Restart brief without the expired cursor", "project.yaml");

  function page(end: number) {
    return {
      ...base,
      projectExtensions: Object.fromEntries(extensions.slice(start, end)),
      ...(!execution.source ? { kindCounts: Object.fromEntries(counts.slice(
        Math.max(0, start - extensions.length), Math.max(0, end - extensions.length),
      )) } : {}),
      ...(end < total ? { omitted: { reason: "byte_budget", remaining: total - end,
        next: { tool: "context.build", arguments: { mode: "brief", view, cursor: cursorAt(end) } } } } : {}),
    };
  }
  const fits = (value: ReturnType<typeof page>) => Buffer.byteLength(serializeToolResult(value)) <= budget;
  const complete = page(total);
  if (fits(complete)) return complete;
  let low = start, high = total;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (fits(page(middle))) low = middle;
    else high = middle;
  }
  if (low === start) throw fileFailure("CONTEXT_LIMIT", "Brief exceeds the MCP result budget", "project.yaml");
  return page(low);
}
