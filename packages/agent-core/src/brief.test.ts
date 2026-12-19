import { resolve } from "node:path";
import { expect, it } from "vitest";
import { loadProject } from "../../project-fs/src/project.js";
import { textFile } from "../../project-fs/src/content.js";
import { buildBrief } from "./brief.js";
import { contextBodyCounts, serializeToolResult } from "./metrics.js";

it("pages whole entries within the escaped MCP budget and invalidates cursors on changes", async () => {
  const files = await loadProject(resolve("fixtures/valid-minimal"));
  const extensions = Object.fromEntries(Array.from({ length: 200 }, (_, index) =>
    ["extension_" + String(index), { schema_version: 1, required: false }]));
  const working = { ...files, project: { ...files.project, extensions } };
  const execution = { id: "one", runId: "run", source: null, baselineId: "baseline_main" };
  const inputs: Parameters<typeof buildBrief>[0] = {
    execution, taskId: "task", basisCommit: "base", view: "working", snapshotToken: "token", working, files,
  };
  const first = buildBrief(inputs, {});
  expect(first.omitted?.reason).toBe("byte_budget");
  const args = first.omitted?.next.arguments;
  if (!args) throw Error("Expected a continuation");
  expect(() => buildBrief({ ...inputs, execution: { ...execution, id: "two" } }, args)).toThrow("BASE_CHANGED");
  expect(() => buildBrief({ ...inputs, working: { ...working, fingerprint: "changed" } }, args)).toThrow("BASE_CHANGED");
  expect(() => buildBrief({ ...inputs, taskId: "가".repeat(3000) }, {})).toThrow("CONTEXT_LIMIT");
  const keys: string[] = [];
  let page = first;
  for (;;) {
    expect(Buffer.byteLength(serializeToolResult(page))).toBeLessThanOrEqual(8192);
    keys.push(...Object.keys(page.projectExtensions));
    expect(keys.length).toBeLessThanOrEqual(200);
    if (!page.omitted) break;
    page = buildBrief(inputs, page.omitted.next.arguments);
  }
  expect(keys).toEqual(Object.keys(extensions));
  expect(page.kindCounts).toEqual({ document: 1 });
  expect(page.draft).toEqual({ state: "absent", comparison: "unavailable" });
});

it("keeps a draft without a source incomparable and counts inserted Unicode points before a common suffix", async () => {
  const files = await loadProject(resolve("fixtures/valid-minimal"));
  const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
  const revision = files.entities.get(source.entityId)?.revisions.get(source.revisionId);
  if (!revision) throw Error("Fixture source missing");
  const draft = textFile("tasks/task/working/ui-draft.md", "🌊" + revision.body);
  const working = { ...files, files: new Map(files.files).set(draft.path, draft) };
  const execution = { id: "one", runId: "run", baselineId: "baseline_main", source };
  const inputs: Parameters<typeof buildBrief>[0] = {
    execution, taskId: "task", basisCommit: "base", view: "basis", snapshotToken: "token", working, files,
  };
  expect(buildBrief(inputs, {}).draft).toMatchObject({
    comparison: "changed", range: { start: 0, sourceEnd: 0, draftEnd: 1 },
  });
  expect(buildBrief({ ...inputs, execution: { ...execution, source: null } }, {}).draft).toEqual({
    state: "present", digest: draft.digest, comparison: "unavailable", bodyOmitted: true,
  });
});

it("separates identical sent text from omitted bodies", () => {
  const context = { data: { body: "한글" } };
  expect(contextBodyCounts({ context, draft: "한글" })).toEqual({ duplicateBodies: 1, omittedBodies: 0 });
  expect(contextBodyCounts({ context, draft: "" }).duplicateBodies).toBe(0);
  expect(contextBodyCounts({ mode: "brief", source: {}, draft: { bodyOmitted: true } }))
    .toEqual({ duplicateBodies: 0, omittedBodies: 2 });
});
