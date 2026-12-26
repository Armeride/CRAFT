import { expect, it } from "vitest";
import { issue } from "../../domain/src/analysis.js";
import { checkpointReviews } from "../../tasks/src/review-history.js";
import { objectFile, textFile } from "../../project-fs/src/content.js";
import { hash } from "../../project-fs/src/files.js";
import { loadProject } from "../../project-fs/src/project.js";
import { analysisOf } from "../../tasks/src/manual.js";
import { serializeToolResult } from "./metrics.js";
import { reportPage, validationPage } from "./reports.js";

const request = { tool: "project.validate", view: "working", snapshotToken: "token", executionId: "agent", cursor: undefined } as const;

it("reconstructs every diagnostic, dependency and context from the complete validation in order", async () => {
  const snapshot = await loadProject("fixtures/game-design");
  const result = analysisOf(snapshot, "baseline_main");
  const extra = Array.from({ length: 63 }, (_, i) => issue("BLOCK_" + String(i), "test", "", {}, true));
  const analysis = { ...result, diagnostics: [...result.diagnostics, ...extra], releaseEligible: false,
    contexts: [{ path: "input.yaml", valid: false, diagnostics: extra.slice(0, 1) }] };
  const summary = validationPage(analysis, { ...request, summaryOnly: true });
  expect(summary).not.toHaveProperty("rows");
  expect(summary.summary).toMatchObject({ diagnostics: analysis.diagnostics.length, invalidContexts: 1, releaseEligible: false });
  expect(summary.summary.blockers).toBeGreaterThan(0);
  expect(summary.summary.blockingDiagnostics).toBeGreaterThanOrEqual(63);
  const rows: unknown[] = [];
  let cursor = summary.next?.arguments.cursor;
  const first = cursor;
  while (cursor) {
    const page = validationPage(analysis, { ...request, cursor });
    expect(Buffer.byteLength(serializeToolResult(page))).toBeLessThanOrEqual(32768);
    if (!page.rows) throw new Error("Missing details");
    rows.push(...page.rows);
    cursor = page.next?.arguments.cursor;
    expect(rows.length).toBeLessThan(200);
  }
  expect(rows).toEqual([
    ...analysis.diagnostics.map(value => ({ kind: "diagnostic", value })),
    ...Object.entries(analysis.nodes).map(([key, value]) => ({ kind: "node", key, value })),
    ...analysis.updates.map(value => ({ kind: "update", value })),
    ...analysis.components.map(value => ({ kind: "component", value })),
    ...analysis.contexts.map(value => ({ kind: "context", value })),
  ]);
  const next = { ...request, cursor: first };
  expect(() => validationPage(analysis, { ...next, executionId: "other" })).toThrow("BASE_CHANGED");
  expect(() => validationPage(analysis, { ...next, snapshotToken: "other" })).toThrow("BASE_CHANGED");
  expect(() => validationPage(analysis, { ...next, view: "basis" })).toThrow("BASE_CHANGED");
  expect(() => validationPage(result, next)).toThrow("BASE_CHANGED");
});

function fragmentText(row: unknown) {
  if (!row || typeof row !== "object" || !("fragment" in row)) throw new Error("Expected fragment");
  const fragment = row.fragment;
  if (!fragment || typeof fragment !== "object" || !("json" in fragment) || typeof fragment.json !== "string")
    throw new Error("Invalid fragment");
  return fragment.json;
}

it("splits oversized rows losslessly within the escaped response budget", () => {
  const paths = { path: '한🌊"\\\r\n'.repeat(6000) };
  const summary = { digest: hash(JSON.stringify(paths)) };
  let page = reportPage(request, summary, [paths]);
  const chunks: string[] = [];
  for (;;) {
    expect(Buffer.byteLength(serializeToolResult(page))).toBeLessThanOrEqual(32768);
    if (page.rows) chunks.push(...page.rows.map(fragmentText));
    if (!page.next) break;
    page = reportPage({ ...request, cursor: page.next.arguments.cursor }, summary, [paths]);
    expect(chunks.length).toBeLessThan(40);
  }
  expect(chunks.join("")).toEqual(JSON.stringify(paths));
});

it("loads only structurally valid author receipts tied to the task and committed run basis", async () => {
  const snapshot = await loadProject("fixtures/valid-minimal");
  const files = new Map(snapshot.files);
  const taskId = "task_outline", root = "tasks/" + taskId + "/";
  const path = root + "working/agent-context-agent_test.json";
  const basisCommit = "a".repeat(40), originalBasis = "1".repeat(40), baselineId = "baseline_main";
  const base = { commit: originalBasis, baseline_id: baselineId };
  files.set(root + "task.yaml", objectFile("task.yaml", { id: taskId, base, outputs: [path] }));
  const manifest = root + "checkpoints/cp_initial-inputs.yaml";
  files.set(manifest, objectFile(manifest, { query: { run_id: "run_prior" }, snapshot_token: "git:" + basisCommit }));
  const proof = { tool: "context-read", basisCommit, baselineFingerprint: "digest", view: "working", sections: [] };
  const saved = { version: 1, runId: "run_prior", taskId, originalBasis, basisCommit, baselineId, source: null,
    receipts: [proof, { ...proof, perspective: { kind: "reader" } }, { ...proof, basisCommit: "other" }] };
  function restore(value: string) {
    files.set(path, textFile(path, value));
    return checkpointReviews({ ...snapshot, files }, taskId, null);
  }
  expect(restore(JSON.stringify(saved))).toEqual([proof]);
  for (const change of [
    { runId: "other" }, { originalBasis: "other" }, { basisCommit: "other" }, { baselineId: "other" },
    { source: { entityId: "a", revisionId: "b" } }, { taskId: "other" }, { receipts: [{ ...proof, sections: [{}] }] },
  ]) expect(restore(JSON.stringify({ ...saved, ...change }))).toEqual([]);
  expect(restore("{")).toEqual([]);
});
