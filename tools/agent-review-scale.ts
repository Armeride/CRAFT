import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunKnowledge } from "../packages/agent-core/src/knowledge.js";
import { serializeToolResult } from "../packages/agent-core/src/metrics.js";
import { hash, newId } from "../packages/project-fs/src/files.js";
import { registerLocal } from "../packages/tasks/src/projects.js";
import { resumeContext } from "../packages/tasks/src/resume-context.js";
import { bindSelection } from "../packages/tasks/src/section-edits.js";
import { TaskService } from "../packages/tasks/src/service.js";
import { commitAll, entityId, revisionId, writeScaleProject } from "./scale-fixture.js";

const target = (n: number) => ({ entityId: entityId(n), revisionId: revisionId(n, 0) });
const source = target(1);
const original = "항로 순서 [[ref:ref_neighbor]]\n" + "항구와 바람\n".repeat(19000) + "일몰";
const draft = "사용자 🌊\n" + original;
const changed = draft.replace("일몰", "일출");
const end = Array.from(draft).length;
const range = { start: end - 2, end };
const baselineId = "baseline_main";
type Run = Awaited<ReturnType<TaskService["start"]>>;

async function open(app: string, run: Run, selected = false, bound = true) {
  const now = new Date().toISOString();
  const selection = selected ? bindSelection(await new TaskService(app).project(run.runId), run.taskId,
    baselineId, source, { ...source, ...range, draftDigest: hash(draft) }) : undefined;
  const knowledge = new RunKnowledge(app, {
    version: 1, id: newId("agent"), provider: "fake", runId: run.runId, registrationId: run.registrationId,
    installationVersion: null, requestDigest: "", state: "running", prompt: "", message: "", events: [],
    lastSequence: 0, pending: null, source: bound ? source : null, baselineId, createdAt: now, updatedAt: now,
    ...(selection ? { selection } : {}),
  });
  await knowledge.initialize();
  return knowledge;
}

async function measure(k: RunKnowledge, scenario: string, tool: string, args: Record<string, unknown>) {
  const started = performance.now();
  const value = await k.call(tool, args);
  const response = Buffer.byteLength(serializeToolResult(value));
  console.log(JSON.stringify({ scenario, tool, request: Buffer.byteLength(JSON.stringify(args)), response,
    ms: Math.round(performance.now() - started) }));
  return { value, response };
}

async function prepare(home: string, entities: number) {
  const root = join(home, "project"), app = join(home, "app");
  await writeScaleProject(root, { entities, revisions: 1 });
  await writeFile(join(root, "entities", source.entityId, "revisions", source.revisionId, "content.md"), original);
  await commitAll(root, "Evidence review measurement");
  const registration = await registerLocal(app, root);
  const tasks = new TaskService(app);
  const start = () => tasks.start(registration.id, { goal: "Review the route" });
  const run = await start();
  const k = await open(app, run, false, false);
  try {
    await k.call("context.build", { mode: "brief" });
    const label = "C-" + String(entities);
    await measure(k, label, "context.build", {});
    const brief = await measure(k, label, "context.build", { mode: "brief" });
    assert.equal(k.receipts.at(-1)?.snapshotToken, k.receipts.at(-2)?.snapshotToken);
    if (entities === 100) await validation(k);
    return { app, root, start, tasks, brief: brief.response };
  } finally { await k.close(); }
}

async function validation(k: RunKnowledge) {
  const full = await measure(k, "validation-full", "project.validate", {});
  const summary = await measure(k, "validation-summary", "project.validate", { mode: "summary" });
  assert.ok(full.value && typeof full.value === "object" && "data" in full.value);
  assert.ok(summary.value && typeof summary.value === "object" && "data" in summary.value);
  const data = summary.value.data;
  assert.ok(data && typeof data === "object" && "summary" in data && "next" in data);
  assert.partialDeepStrictEqual(data.summary, { nodes: 100, releaseEligible: false });
  const next = data.next;
  assert.ok(next && typeof next === "object" && "arguments" in next);
  const args = next.arguments;
  assert.ok(args && typeof args === "object" && "cursor" in args);
  const details = await measure(k, "validation-page", "project.validate", { mode: "details", cursor: args.cursor });
  assert.partialDeepStrictEqual(details.value, { data: { summary: data.summary } });
  await assert.rejects(k.call("project.validate", { cursor: args.cursor }), /REQUEST_INVALID/);
}

async function find(k: RunKnowledge) {
  await k.call("context.build", { mode: "brief" });
  const query = { text: "항로 순서" };
  await measure(k, "A-search", "knowledge.search", query);
  await measure(k, "A-select", "knowledge.search", { ...query, evidence: { kind: "sourcebook", target: source } });
  const selection = k.receipts.at(-1)?.selection;
  assert.ok(selection);
  assert.deepEqual(selection.required.map(row => row.target), [target(0), source]);
  assert.partialDeepStrictEqual(await k.call("context.coverage", {}), { summary: { required: 2, unreadRequired: 2 } });
  await selection.required.reduce(async (prior, { target: pin, start, end: last }) => {
    await prior;
    await measure(k, "A-ranges", "context.read", { target: pin, range: { start, end: last } });
  }, Promise.resolve());
  assert.partialDeepStrictEqual(await k.call("context.coverage", {}), { summary: { unreadRequired: 0 } });
  await measure(k, "A-full", "entity.getMany", { targets: [target(0), source] });
}

async function resume(f: Awaited<ReturnType<typeof prepare>>, run: Run) {
  const { tasks, app, root } = f;
  await tasks.saveDraft(run.runId, "resume-notes.json", JSON.stringify({
    decisions: ["Keep route"], openQuestions: ["When?"], nextActions: ["Read draft"],
  }), null);
  await tasks.saveDraft(run.runId, "ui-draft.md", "old", null);
  const k = await open(app, run);
  try {
    await find(k);
    await k.call("context.read", { target: "draft" });
    await k.call("task.checkpoint", { summary: "Two revisions read" });
  } finally { await k.close(); }
  const saved = (await tasks.run(run.runId)).run;
  assert.ok(saved.headCommit);
  const fresh = join(app, "fresh");
  const registration = await registerLocal(fresh, root);
  const restored = new TaskService(fresh);
  const next = await restored.resume(registration.id, run.taskId, "refs/heads/" + run.branch, saved.headCommit);
  assert.partialDeepStrictEqual(await resumeContext(restored, next.runId), { decisions: ["Keep route"], openQuestions: ["When?"] });
  await restored.saveDraft(next.runId, "ui-draft.md", "new", hash("old"));
  const reader = await open(fresh, next);
  try {
    await reader.call("context.build", { mode: "brief" });
    const progress = await measure(reader, "D-resume", "context.coverage", {});
    assert.partialDeepStrictEqual(progress.value, { summary: { documents: 11, unreadDocuments: 9, unreadRequired: 0 } });
    await measure(reader, "D-resume", "context.read", { target: "draft" });
    await measure(reader, "D-full", "context.build", {});
    await measure(reader, "E-resume", "context.coverage", {});
    await measure(reader, "E-resume", "entity.getMany", { targets: Array.from({ length: 8 }, (_, i) => target(i + 2)) });
    const done = await measure(reader, "E-resume", "context.coverage", {});
    assert.partialDeepStrictEqual(done.value, { summary: { documents: 11, unreadDocuments: 0, missing: 0 } });
    await measure(reader, "E-full", "entity.getMany", { targets: Array.from({ length: 10 }, (_, i) => target(i)) });
  } finally { await reader.close(); }
}

async function edit(f: Awaited<ReturnType<typeof prepare>>, selected: boolean) {
  const run = await f.start();
  const { runId, taskId } = run;
  await f.tasks.saveDraft(runId, "ui-context.json", JSON.stringify({ version: 1, source }), null);
  await f.tasks.saveDraft(runId, "ui-draft.md", draft, null);
  const k = await open(f.app, run, selected);
  try {
    const label = selected ? "B-range" : "B-full";
    const before = await f.tasks.project(runId);
    await k.call("knowledge.search", { text: "항로 순서" });
    await measure(k, label, "context.build", selected ? { mode: "brief" } : {});
    if (selected) await measure(k, label, "context.read", { target: "draft", range });
    const args = { requestId: randomUUID(), expectedSnapshot: before.fingerprint, ...(selected
      ? { draftDigest: hash(draft), edits: [{ ...range, digest: hash("일몰"), replacement: "일출" }] }
      : { title: "기획 항목 1 · 0", body: changed }) };
    await measure(k, label, "changes.propose", args);
    const saved = await f.tasks.project(runId);
    assert.equal(saved.files.get("tasks/" + taskId + "/working/ui-draft.md")?.text, changed);
    await measure(k, label + "-replay", "changes.propose", args);
    assert.equal((await f.tasks.project(runId)).fingerprint, saved.fingerprint);
  } finally { await k.close(); }
}

const home = await mkdtemp(join(tmpdir(), "craft-review-"));
try {
  const small = await prepare(join(home, "small"), 10);
  const large = await prepare(join(home, "large"), 100);
  assert.ok(large.brief <= small.brief * 1.1);
  await resume(small, await small.start());
  await edit(small, false);
  await edit(small, true);
} finally { await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
