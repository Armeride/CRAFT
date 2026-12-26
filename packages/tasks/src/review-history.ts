import { Ajv2020 } from "ajv/dist/2020.js";
import { canonicalJson } from "../../domain/src/canonical.js";
import type { ProjectSnapshot } from "../../domain/src/model.js";
import { rawObject } from "../../project-fs/src/content.js";
import type { ContextManifest, Task } from "../../schema/src/generated.js";
import type { Target, Range } from "./section-contracts.js";

export interface ReadEvidence extends Range {
  target: Target | "draft";
  bodyDigest: string;
  digest: string;
}

// Deliberately exclude edit grants, tool input and arbitrary response text.
export interface ReviewReceipt {
  tool: string;
  view: "basis" | "working";
  perspective?: unknown;
  basisCommit: string;
  baselineFingerprint: string;
  sections?: ReadEvidence[];
  selection?: {
    required: ReadEvidence[];
    omitted: { required: number; missing: unknown[]; moreMissing: number };
  };
}

interface SavedReview {
  taskId: string;
  originalBasis: string;
  runId: string;
  basisCommit: string;
  baselineId: string;
  source: Target | null;
  receipts: ReviewReceipt[];
}

const string = { type: "string" };
const integer = { type: "integer", minimum: 0 };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", properties, required });
const pair = object({ entityId: string, revisionId: string });
const sections = { type: "array", items: object({
  target: { oneOf: [{ const: "draft" }, pair] }, bodyDigest: string, start: integer, end: integer, digest: string,
}) };
const valid = new Ajv2020({ strict: false }).compile<SavedReview>(object({
  version: { const: 1 }, taskId: string, originalBasis: string, runId: string, basisCommit: string, baselineId: string,
  source: { oneOf: [pair, { type: "null" }] },
  receipts: { type: "array", maxItems: 500, items: object({
    tool: string, view: { enum: ["basis", "working"] }, basisCommit: string, baselineFingerprint: string,
    sections, selection: object({ required: sections, omitted: object({
      required: integer, missing: { type: "array" }, moreMissing: integer,
    }) }),
  }, ["tool", "view", "basisCommit", "baselineFingerprint"]) },
}));

function parse(text: string) {
  try {
    const data: unknown = JSON.parse(text);
    if (valid(data)) return data;
  } catch {
    // Historical working files need not contain valid receipts.
  }
  return undefined;
}

function matches(saved: SavedReview, task: Task, source: Target | null, bases: Map<string, string>) {
  return saved.taskId === task.id && saved.originalBasis === task.base.commit &&
    saved.baselineId === task.base.baseline_id && canonicalJson(saved.source) === canonicalJson(source) &&
    bases.get(saved.runId) === "git:" + saved.basisCommit;
}

function committedBases(snapshot: ProjectSnapshot, root: string) {
  const bases = new Map<string, string>();
  for (const path of snapshot.files.keys()) {
    if (!path.startsWith(root + "checkpoints/cp_") || !path.endsWith("-inputs.yaml")) continue;
    const manifest = rawObject<ContextManifest>(snapshot.files, path);
    const runId = manifest.query["run_id"];
    if (typeof runId === "string") bases.set(runId, manifest.snapshot_token);
  }
  return bases;
}

export function checkpointReviews(snapshot: ProjectSnapshot, taskId: string, source: Target | null, executionId?: string) {
  const root = "tasks/" + taskId + "/";
  const task = rawObject<Task>(snapshot.files, root + "task.yaml");
  const bases = committedBases(snapshot, root);
  const receipts: ReviewReceipt[] = [];
  for (const path of task.outputs) {
    if (!path.startsWith(root + "working/agent-context-") || !path.endsWith(".json")) continue;
    if (executionId && path !== root + "working/agent-context-" + executionId + ".json") continue;
    const saved = parse(snapshot.files.get(path)?.text ?? "");
    if (!saved || !matches(saved, task, source, bases)) continue;
    for (const receipt of saved.receipts)
      if (receipt.basisCommit === saved.basisCommit && receipt.perspective === undefined) receipts.push(receipt);
  }
  return receipts;
}
