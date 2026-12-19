import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RunKnowledge } from "../packages/agent-core/src/knowledge.js";
import { contextBodyCounts, serializeToolResult } from "../packages/agent-core/src/metrics.js";
import { hash, newId } from "../packages/project-fs/src/files.js";
import { registerLocal } from "../packages/tasks/src/projects.js";
import { TaskService } from "../packages/tasks/src/service.js";
import { commitAll, entityId, revisionId, writeScaleProject } from "./scale-fixture.js";

const source = { entityId: entityId(1), revisionId: revisionId(1, 0) };
const header = '# 지도\n```yaml\n제목: "지도"\n경로: C:\\항구\n```\n| 장면 | 설명 |\n| --- | --- |\n';
const original = (header + '| 항해 | "긴 수평선"과 바람 \\ 북쪽 |\n'.repeat(6000)).slice(0, 139998) + "🌊끝";
const edited = original.replace("끝", "도착");

async function measure(knowledge: RunKnowledge, brief: boolean) {
  const start = performance.now();
  const value = await knowledge.call("context.build", brief ? { mode: "brief" } : {});
  const result = serializeToolResult(value);
  const stats = {
    bytes: Buffer.byteLength(result), ms: Math.round(performance.now() - start),
    rssMiB: Math.round(process.memoryUsage.rss() / 1024 / 1024), ...contextBodyCounts(value),
  };
  return { value, stats };
}

function expectedBrief(bound: boolean, draft: string | null, fingerprint: string) {
  const state = draft === null ? "absent" : "present";
  let comparison = "unavailable";
  if (draft !== null && bound) comparison = draft === original ? "identical" : "changed";
  return {
    workingFingerprint: fingerprint,
    source: bound ? { ...source, digest: hash(original), bodyOmitted: true } : null,
    draft: {
      state: draft === "" ? "empty" : state, comparison,
      ...(draft === null ? {} : { digest: hash(draft), bodyOmitted: true }),
      ...(comparison === "changed" ? { range: {
        unit: "codePoint", start: draft ? 139999 : 0, sourceEnd: 140000, draftEnd: draft ? 140001 : 0,
      } } : {}),
    },
  };
}

async function compare(knowledge: RunKnowledge, entities: number, draft: string | null) {
  const { runId, source: bound } = knowledge.execution;
  const before = await knowledge.tasks.project(runId);
  const full = await measure(knowledge, false);
  const brief = await measure(knowledge, true);
  const expected = expectedBrief(Boolean(bound), draft, before.fingerprint);
  const { comparison } = expected.draft;
  assert.ok(brief.value && typeof brief.value === "object" && "draft" in brief.value);
  assert.deepEqual(brief.value.draft, expected.draft);
  assert.partialDeepStrictEqual(brief.value, bound ? expected : { ...expected, kindCounts: { document: entities } });
  assert.ok(!("context" in brief.value) && !JSON.stringify(brief.value).includes("수평선"));
  assert.deepEqual(knowledge.receipts.at(-1)?.targets, []);
  assert.equal(knowledge.receipts.at(-1)?.snapshotToken, knowledge.receipts.at(-2)?.snapshotToken);
  assert.equal((await knowledge.tasks.project(runId)).fingerprint, before.fingerprint);
  assert.equal(full.stats.duplicateBodies, Number(comparison === "identical"));
  assert.equal(brief.stats.duplicateBodies, 0);
  assert.equal(brief.stats.omittedBodies, Number(Boolean(bound)) + Number(draft !== null));
  assert.ok(brief.stats.bytes <= 8192);
  console.log(JSON.stringify({ entities, bound: Boolean(bound), state: expected.draft.state, comparison,
    full: full.stats, brief: brief.stats }));
  return brief.stats.bytes;
}

async function compareSections(knowledge: RunKnowledge, entities: number) {
  const full = await measure(knowledge, false);
  const brief = await measure(knowledge, true);
  const starting = knowledge.receipts.at(-1);
  const bound = knowledge.execution.source !== null;
  const start = performance.now();
  const result = await knowledge.call("context.read", {
    target: bound ? "draft" : "baseline", terms: bound ? ["도착"] : ["🌊끝", "항구"],
  });
  const readBytes = Buffer.byteLength(serializeToolResult(result));
  const readMs = Math.round(performance.now() - start);
  const receipt = knowledge.receipts.at(-1);
  assert.equal(receipt?.snapshotToken, starting?.snapshotToken);
  assert.equal(receipt?.tool, "context-read");
  assert.deepEqual(receipt.targets, []);
  const text = bound ? edited : original;
  const points = Array.from(text);
  assert.ok(receipt.sections);
  assert.equal(receipt.sections.length, bound ? 1 : 2);
  for (const item of receipt.sections) {
    assert.deepEqual(item.target, bound ? "draft" : source);
    assert.equal(item.bodyDigest, hash(text));
    assert.equal(item.digest, hash(points.slice(item.start, item.end).join("")));
  }
  const total = brief.stats.bytes + readBytes;
  assert.ok(readBytes <= 32768 && total < full.stats.bytes);
  console.log(JSON.stringify({ entities, bound, fullBytes: full.stats.bytes, briefBytes: brief.stats.bytes,
    readBytes, total, readMs, rssMiB: Math.round(process.memoryUsage.rss() / 1024 / 1024) }));
}

async function runFixture(home: string, entities: number, bound: boolean) {
  const root = join(home, "project"), app = join(home, "app");
  await writeScaleProject(root, { entities, revisions: 1 });
  await writeFile(join(root, "entities", source.entityId, "revisions", source.revisionId, "content.md"), original);
  await commitAll(root, "brief context fixture");
  const registration = await registerLocal(app, root);
  const run = await new TaskService(app).start(registration.id, { goal: "Measure context transfer" });
  const now = new Date().toISOString();
  const knowledge = new RunKnowledge(app, {
    version: 1, id: newId("agent"), provider: "fake", runId: run.runId, registrationId: registration.id,
    installationVersion: null, requestDigest: "", state: "running", prompt: "", message: "", events: [],
    lastSequence: 0, pending: null, source: bound ? source : null, baselineId: "baseline_main", createdAt: now, updatedAt: now,
  });
  try {
    await knowledge.initialize();
    await measure(knowledge, false);
    await measure(knowledge, true);
    const first = await compare(knowledge, entities, null);
    if (!bound) {
      await compareSections(knowledge, entities);
      return first;
    }
    const save = async (draft: string, digest: string | null) => {
      await knowledge.tasks.saveDraft(run.runId, "ui-draft.md", draft, digest);
      await compare(knowledge, entities, draft);
    };
    await save("", null);
    await save(original, hash(""));
    await save(edited, hash(original));
    await compareSections(knowledge, entities);
    return first;
  } finally { await knowledge.close(); }
}

const home = await mkdtemp(join(tmpdir(), "craft-brief-"));
try {
  await runFixture(join(home, "bound"), 10, true);
  const small = await runFixture(join(home, "small"), 10, false);
  const large = await runFixture(join(home, "large"), 100, false);
  assert.ok(large <= small * 1.1);
} finally { await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
