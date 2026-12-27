import { hash } from "../../project-fs/src/files.js";
import { metricsSnapshot, resetMetrics } from "../../domain/src/instrumentation.js";
import { resumeContext } from "../../tasks/src/resume-context.js";
import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  indexFixture,
  removeIndexFixture,
  type IndexFixture,
} from "../../indexer/src/test-helpers.js";
import { registerLocal } from "../../tasks/src/projects.js";
import { TaskService } from "../../tasks/src/service.js";
import { ManualService } from "../../tasks/src/manual.js";
import { repositoryGuard } from "../../git-workspace/src/worktree.js";
import { AgentService } from "./service.js";
import { FakeAdapter } from "./fake.js";
import { AgentError } from "./contracts.js";
import type { AgentAdapter, AgentExecution } from "./contracts.js";
import { pause } from "./process.js";

const fixtures: IndexFixture[] = [];
const services: AgentService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  for (const fixture of fixtures.splice(0)) await removeIndexFixture(fixture);
});

async function setup(adapter: AgentAdapter = new FakeAdapter()) {
  const fixture = await indexFixture();
  fixtures.push(fixture);
  const registration = await registerLocal(fixture.app, fixture.root);
  const tasks = new TaskService(fixture.app);
  const run = await tasks.start(registration.id, { goal: "Agent acceptance" });
  await tasks.saveDraft(
    run.runId,
    "ui-draft.md",
    "Preserved original draft",
    null,
  );
  const service = new AgentService(fixture.app, {
    adapters: { fake: adapter },
  });
  services.push(service);
  await service.initialize();
  return { ...fixture, registration, tasks, run, service };
}

async function until(
  service: AgentService,
  id: string,
  condition: (record: AgentExecution) => boolean,
): Promise<AgentExecution> {
  for (let n = 0; n < 200; n++) {
    const record = await service.get(id);
    if (condition(record)) return record;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error("Expected execution state did not arrive");
}

describe("bound agent execution and preservation", () => {
  it("streams progress without reloading drafts and preserves the final delta on cancel and resume", async () => {
    const pieces = [...Array.from({ length: 32 }, () => "진행 중 "), "마지막 🌊"];
    const transcript = pieces.join("");
    const notices: string[] = [];
    const f = await setup({
      execute: async context => {
        resetMetrics();
        await pieces.reduce(async (previous, text) => {
          await previous;
          await context.emit({ type: "message.delta", text });
        }, Promise.resolve());
        await pause(120000, context.signal);
      },
    });
    f.service.options.changed = async (_registration, type, runId) => {
      notices.push(type);
      if (type === "agent.progress") await f.service.list(runId);
    };
    const started = await f.service.start(f.run.runId, {
      requestId: randomUUID(), provider: "fake", prompt: "Stream a status update",
    }, "http://127.0.0.1:4173");
    await until(f.service, started.id, record => record.message === transcript);
    const metrics = metricsSnapshot();
    expect(metrics["fs.captureFiles.all"]).toBeUndefined();
    expect(metrics["fs.captureFiles.canonical"]).toBeUndefined();
    expect(notices.filter(type => type === "task.changed")).toHaveLength(1);
    expect(notices).toContain("agent.progress");
    await f.service.cancel(started.id);
    await f.service.wait(started.id);
    expect(notices.at(-1)).toBe("task.changed");
    const resumed = await f.service.fork(started.id);
    expect((await resumeContext(f.tasks, resumed.runId)).previous).toMatchObject({ result: transcript, state: "cancelled" });
    const snapshot = await f.tasks.project(resumed.runId);
    expect(snapshot.files.get("tasks/" + f.run.taskId + "/working/ui-draft.md")?.text).toBe("Preserved original draft");
  }, 150000);

  it("applies selected edits once, refuses wider writes and preserves the user's draft on fork", async () => {
    const f = await setup({ execute: context => pause(180000, context.signal) });
    const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
    const prefix = "직접 수정 🌊\r\n";
    const draft = prefix + "첫째\r\n둘째\r\n고정";
    const start = Array.from(prefix).length;
    const selection = { ...source, start, end: start + 6, draftDigest: hash(draft) };
    const runId = f.run.runId;
    await f.tasks.saveDraft(runId, "ui-draft.md", draft, hash("Preserved original draft"));
    const begin = () => f.service.start(runId, {
      requestId: randomUUID(), provider: "fake", prompt: "선택 구간 수정", selection,
    }, "http://127.0.0.1:4173");
    await expect(begin()).rejects.toThrow("EDIT_SCOPE_FORBIDDEN");
    await f.tasks.saveDraft(runId, "ui-context.json", JSON.stringify({ version: 1, source }), null);
    const started = await begin();
    const tool = (name: string, args: Record<string, unknown>) => f.service.callTool(started.id, name, args);
    const before = await f.tasks.project(runId);
    const expectedSnapshot = before.fingerprint;
    const first = { start, end: start + 2, digest: hash("첫째"), replacement: "첫 번째" };
    const second = { start: start + 4, end: start + 6, digest: hash("둘째"), replacement: "두 번째" };
    const request = { requestId: randomUUID(), expectedSnapshot, draftDigest: hash(draft), edits: [second, first] };
    const propose = (args: Record<string, unknown>) => tool("changes.propose", args);
    await expect(tool("context.build", { mode: "brief" })).resolves.toMatchObject({
      selection: { start, end: selection.end, unit: "codePoint", draftDigest: hash(draft) },
    });
    await expect(propose({ ...request, body: "우회" })).rejects.toThrow("REQUEST_INVALID");
    await expect(tool("changes.proposeBatch", { items: [] })).rejects.toThrow("REQUEST_INVALID");
    await expect(propose(request)).rejects.toThrow("EDIT_READ_REQUIRED");
    const read = (from: number, end: number) => tool("context.read", {
      target: "draft", range: { start: from, end }, expectedSnapshot,
    });
    await expect(read(0, 2)).resolves.toMatchObject({ rangeDigest: hash("직접") });
    await expect(propose({ ...request, edits: [{ ...first, start: 0, end: 2, digest: hash("직접") }] }))
      .rejects.toThrow("EDIT_SCOPE_FORBIDDEN");
    await expect(read(first.start, first.end)).resolves.toMatchObject({ rangeDigest: first.digest });
    await expect(read(second.start, second.end)).resolves.toMatchObject({ rangeDigest: second.digest });
    await expect(propose({ ...request, expectedSnapshot: "0".repeat(64) })).rejects.toThrow("BASE_CHANGED");
    expect((await f.tasks.project(runId)).fingerprint).toBe(expectedSnapshot);
    const saved = await propose(request);
    const after = await f.tasks.project(runId);
    await expect(propose(request)).resolves.toEqual(saved);
    await expect(propose({ ...request, edits: [first] })).rejects.toThrow("REQUEST_ID_REUSED");
    expect((await f.tasks.project(runId)).fingerprint).toBe(after.fingerprint);
    await f.service.cancel(started.id);
    await f.service.wait(started.id);
    expect((await f.service.get(started.id)).state).toBe("cancelled");
    const next = await f.service.fork(started.id);
    const snapshot = await f.tasks.project(next.runId);
    const expected = prefix + "첫 번째\r\n두 번째\r\n고정";
    const path = "tasks/" + f.run.taskId + "/working/ui-draft.md";
    expect(snapshot.files.get(path)?.digest).toBe(hash(expected));
    expect(snapshot.baselines.get("baseline_main")?.value).toEqual(before.baselines.get("baseline_main")?.value);
    const previous = before.entities.get(source.entityId)?.revisions;
    const revisions = snapshot.entities.get(source.entityId)?.revisions;
    expect(revisions?.get(source.revisionId)?.body).toBe(previous?.get(source.revisionId)?.body);
    const added = [...(revisions?.values() ?? [])].filter(item => !previous?.has(item.meta.revision_id));
    expect(added).toMatchObject([{ body: expected, meta: { parents: [source.revisionId], status: "draft" } }]);
    expect((await new ManualService(f.app).inspect(next.runId)).proposals).toHaveLength(1);
  }, 240000);

  it("uses the local fixture prompt only inside a selected range and never carries edit permission to another start", async () => {
    const f = await setup();
    const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
    const runId = f.run.runId;
    await f.tasks.saveDraft(runId, "ui-context.json", JSON.stringify({ version: 1, source }), null);
    const selection = { ...source, start: 10, end: 18, draftDigest: hash("Preserved original draft") };
    const started = await f.service.start(runId, {
      provider: "fake", requestId: randomUUID(), prompt: "edited", selection,
    }, "http://127.0.0.1:4173");
    await f.service.wait(started.id);
    const record = await f.service.get(started.id);
    expect(record.state, record.diagnostic).toBe("completed");
    const snapshot = await f.tasks.project(runId);
    const path = "tasks/" + f.run.taskId + "/working/ui-draft.md";
    expect(snapshot.files.get(path)?.text).toBe("Preserved edited draft");
    await expect(f.service.start(runId, {
      provider: "fake", requestId: randomUUID(), prompt: "again", selection,
    }, "http://127.0.0.1:4173")).rejects.toThrow("BASE_CHANGED");
  }, 180000);

  it("keeps batch alternatives bound to the same source and inherits its metadata", async () => {
    const f = await setup({ execute: context => pause(120000, context.signal) });
    const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
    await f.tasks.saveDraft(f.run.runId, "ui-context.json", JSON.stringify({ version: 1, source }), null);
    const started = await f.service.start(f.run.runId, {
      requestId: randomUUID(), provider: "fake", prompt: "Alternative drafts",
    }, "http://127.0.0.1:4173");
    const before = await f.tasks.project(f.run.runId);
    const brief = await f.service.callTool(started.id, "context.build", {
      mode: "brief", view: "basis", expectedSnapshot: before.fingerprint,
    });
    expect(brief).toMatchObject({
      taskId: f.run.taskId, basisCommit: f.run.basisCommit, view: "basis", workingFingerprint: before.fingerprint,
      source: { ...source, bodyOmitted: true },
      draft: { state: "present", comparison: "changed", bodyOmitted: true, range: { unit: "codePoint" } },
    });
    expect(JSON.stringify(brief)).not.toContain("Preserved original draft");
    const partial = (target: string) => f.service.callTool(started.id, "context.read", {
      target, view: "basis", expectedSnapshot: before.fingerprint, range: { start: 0, end: 3 },
    });
    await expect(partial("source")).resolves.toMatchObject({ sections: [{ target: source, text: "# 기" }] });
    await expect(partial("draft")).resolves.toMatchObject({ sections: [{ target: "draft", text: "Pre" }] });
    const items = ["one", "two"].map(temporaryId => ({ temporaryId, title: temporaryId, body: temporaryId }));
    const request = { requestId: randomUUID(), expectedSnapshot: before.fingerprint, items };
    await expect(f.service.callTool(started.id, "changes.proposeBatch", {
      ...request, items: items.map(item => ({ ...item, entityId: "ent_other" })),
    })).rejects.toThrow("REQUEST_INVALID");
    await expect(f.service.callTool(started.id, "changes.proposeBatch", request)).resolves.toMatchObject({
      items: items.map(({ temporaryId }) => ({ temporaryId, entityId: source.entityId })),
    });
    const saved = await f.tasks.project(f.run.runId);
    await expect(f.service.callTool(started.id, "context.build", {
      mode: "brief", view: "basis", expectedSnapshot: before.fingerprint,
    })).rejects.toThrow("BASE_CHANGED");
    await expect(partial("draft")).rejects.toThrow("BASE_CHANGED");
    expect(saved.entities.size).toBe(before.entities.size);
    const original = before.entities.get(source.entityId)?.revisions;
    const revisions = saved.entities.get(source.entityId)?.revisions;
    const added = [...(revisions?.values() ?? [])].filter(row => !original?.has(row.meta.revision_id));
    expect(added).toHaveLength(2);
    for (const row of added) {
      expect(row.meta.parents).toEqual([source.revisionId]);
      expect(row.meta.references).toEqual(original?.get(source.revisionId)?.meta.references);
    }
    await f.service.cancel(started.id);
    await f.service.wait(started.id);
  }, 180000);

  it("reads one ordered snapshot and atomically preserves linked drafts across retries", async () => {
    const f = await setup({ execute: context => pause(120000, context.signal) });
    const started = await f.service.start(f.run.runId, {
      requestId: randomUUID(), provider: "fake", prompt: "Batch acceptance",
    }, "http://127.0.0.1:4173");
    const tool = (name: string, args: Record<string, unknown>) => f.service.callTool(started.id, name, args);
    const target = { entityId: "ent_overview", revisionId: "rev_overview_a" };
    const before = await f.tasks.project(f.run.runId);
    const read = await tool("entity.getMany", {
      targets: [target, { ...target, revisionId: "rev_absent" }, target],
    });
    expect(read).toMatchObject({
      workingFingerprint: before.fingerprint,
      data: [{ data: target }, { code: "REVISION_NOT_FOUND" }, { data: target }],
    });
    await expect(tool("entity.getMany", { targets: Array.from({ length: 33 }, () => target) })).rejects.toThrow("REQUEST_INVALID");
    const link = { reference_id: "ref_place", relation: "related_to", propagation: "none",
      update_policy: "pinned", target: { temporaryId: "place" } };
    const first = { temporaryId: "person", title: "항해사", body: "첫 초안", references: [link] };
    const second = { temporaryId: "place", title: "항구", body: "둘째 초안" };
    const request = { requestId: randomUUID(), expectedSnapshot: before.fingerprint, items: [first, second] };
    const propose = (args: Record<string, unknown>) => tool("changes.proposeBatch", args);
    await expect(propose({ ...request, items: [first, first] })).rejects.toThrow("DUPLICATE_CHANGE");
    await expect(propose({ ...request, items: [first] })).rejects.toThrow("REVISION_NOT_FOUND");
    await expect(propose({ ...request, items: [first, { ...second, kind: "narrative.character" }] }))
      .rejects.toMatchObject({ diagnostics: [expect.objectContaining({ params: { itemIndex: 1 } })] });
    expect((await f.tasks.project(f.run.runId)).fingerprint).toBe(before.fingerprint);
    const result = await propose(request);
    const saved = await f.tasks.project(f.run.runId);
    expect(await propose(request)).toEqual(result);
    await expect(propose({ ...request, items: [second] })).rejects.toThrow("REQUEST_ID_REUSED");
    await expect(propose({ ...request, requestId: randomUUID() })).rejects.toThrow("BASE_CHANGED");
    expect((await f.tasks.project(f.run.runId)).fingerprint).toBe(saved.fingerprint);
    const drafts = [...saved.entities.values()].filter(entity => !before.entities.has(entity.value.id));
    expect(drafts).toHaveLength(2);
    const revisions = drafts.flatMap(entity => [...entity.revisions.values()].map(revision => revision.meta));
    const place = revisions.find(meta => meta.title === second.title);
    const person = revisions.find(meta => meta.title === first.title);
    expect(person?.references[0]?.target).toEqual({ entity_id: place?.entity_id, revision_id: place?.revision_id });
    expect(revisions.every(meta => meta.status === "draft" && meta.created_by.type === "agent")).toBe(true);
    expect(saved.baselines.get("baseline_main")?.value).toEqual(before.baselines.get("baseline_main")?.value);
    expect(saved.files.get(`tasks/${f.run.taskId}/working/ui-draft.md`)?.text).toBe(second.body);
    expect([...saved.files.keys()].filter(path => path.startsWith(`tasks/${f.run.taskId}/proposals/`))).toHaveLength(2);
    expect([...saved.files.keys()].filter(path => !before.files.has(path) && path.includes("/checkpoints/") && !path.endsWith("-inputs.yaml"))).toHaveLength(1);
    await f.service.cancel(started.id);
    await f.service.wait(started.id);
    expect((await f.service.get(started.id)).state).toBe("cancelled");
  }, 180000);

  it("streams a managed proposal once, preserves exact context receipts and leaves the target untouched", async () => {
    const f = await setup(),
      before = await repositoryGuard(f.root),
      input = {
        requestId: randomUUID(),
        provider: "fake" as const,
        prompt: "새 원문을 작성한다.",
      };
    const started = await f.service.start(
      f.run.runId,
      input,
      "http://127.0.0.1:4173",
    );
    await f.service.wait(started.id);
    const record = await f.service.get(started.id);
    expect(record.state, record.code).toBe("completed");
    expect(record.checkpointId).toBeTruthy();
    expect(record.message).toContain("Local fixture");
    expect(record.metrics?.elapsedMs).toBeGreaterThan(0);
    expect(record.metrics?.tools).toMatchObject([
      { name: "context.build", calls: 1, failures: 0 },
      { name: "changes.propose", calls: 1, failures: 0 },
      { name: "project.validate", calls: 1, failures: 0 },
    ]);
    expect(record.metrics?.usage).toBeUndefined();
    const current = await f.tasks.project(f.run.runId);
    const inspection = await new ManualService(f.app).inspect(f.run.runId);
    expect(inspection.proposals).toHaveLength(1);
    const created = inspection.proposals[0]!.changes.find(
      (change) => change.action === "add_revision",
    )!;
    const revision = current.entities
      .get(created.entity_id)!
      .revisions.get(created.revision_id)!;
    expect(revision.meta.created_by.type).toBe("agent");
    expect(revision.meta.status).toBe("draft");
    expect(
      current.baselines.get("baseline_main")!.value.selected[created.entity_id],
    ).toBeUndefined();
    expect(revision.body).toContain(input.prompt);
    expect(
      current.files.get(
        `tasks/${f.run.taskId}/working/agent-context-${record.id}.json`,
      )!.text,
    ).toContain("snapshotToken");
    expect(
      (await f.service.start(f.run.runId, input, "http://127.0.0.1:4173")).id,
    ).toBe(record.id);
    await expect(
      f.service.start(
        f.run.runId,
        { ...input, prompt: "different" },
        "http://127.0.0.1:4173",
      ),
    ).rejects.toThrow("REQUEST_ID_REUSED");
    expect(await repositoryGuard(f.root)).toEqual(before);
  }, 120000);

  it("waits for scoped answers, expires them after use, and preserves pending input on cancellation", async () => {
    const f = await setup(new FakeAdapter({ ask: true })),
      started = await f.service.start(
        f.run.runId,
        {
          requestId: randomUUID(),
          provider: "fake",
          prompt: "Question acceptance",
        },
        "http://127.0.0.1:4173",
      );
    const asked = await until(
      f.service,
      started.id,
      (record) => record.state === "waiting_for_input",
    );
    await expect(
      f.service.respond(started.id, randomUUID(), { allow: true }),
    ).rejects.toThrow("AGENT_INPUT_EXPIRED");
    await f.service.respond(started.id, asked.pending!.id, {
      allow: true,
      answers: { focus: ["Rules"] },
    });
    const approval = await until(
      f.service,
      started.id,
      (record) => record.pending?.kind === "approval",
    );
    await expect(f.tasks.assertExecutionIdle(f.run.runId)).rejects.toThrow(
      /WORKTREE_BUSY/,
    );
    await f.service.cancel(started.id);
    await f.service.wait(started.id);
    const result = await f.service.get(started.id);
    expect(result.state, result.code).toBe("cancelled");
    expect(result.pending).toBeNull();
    expect(result.checkpointId).toBeTruthy();
    await expect(
      f.service.respond(started.id, approval.pending!.id, { allow: true }),
    ).rejects.toThrow("AGENT_INPUT_EXPIRED");
    expect(
      (await f.tasks.project(f.run.runId)).files.get(
        `tasks/${f.run.taskId}/working/ui-draft.md`,
      )!.text,
    ).toBe("Preserved original draft");
    const snapshot = await f.tasks.project(f.run.runId);
    expect(
      snapshot.files.get(
        `tasks/${f.run.taskId}/working/agent-result-${result.id}.json`,
      )!.text,
    ).toContain("Fixture draft creation");
    await expect(
      f.service.start(
        f.run.runId,
        { requestId: randomUUID(), provider: "fake", prompt: "Retry" },
        "http://127.0.0.1:4173",
      ),
    ).rejects.toThrow("AGENT_NEW_RUN_REQUIRED");
    // A restart sees a persisted stale request but never grants it again.
    await writeFile(
      join(f.app, "agents", result.id, "execution.json"),
      JSON.stringify({
        ...result,
        state: "waiting_for_input",
        pending: approval.pending,
      }),
    );
    const restarted = new AgentService(f.app);
    services.push(restarted);
    await restarted.initialize();
    expect(await restarted.get(result.id)).toMatchObject({
      state: "interrupted",
      pending: null,
      code: "AGENT_INTERRUPTED",
    });
    await expect(
      restarted.respond(result.id, approval.pending!.id, { allow: true }),
    ).rejects.toThrow("AGENT_INPUT_EXPIRED");
  }, 120000);

  it("keeps unconfirmed termination distinct from cancellation and blocks cleanup and integration", async () => {
    let privateToken = "";
    const f = await setup({
      async execute(context) {
        privateToken = context.mcp.token;
        try {
          await pause(60000, context.signal);
        } catch {
          throw new AgentError("AGENT_TERMINATION_UNCONFIRMED", {
            message: "Sensitive fixture",
            token: privateToken,
            authorization: "Bearer " + privateToken,
          });
        }
      },
    });
    const record = await f.service.start(
      f.run.runId,
      {
        requestId: randomUUID(),
        provider: "fake",
        prompt: "Termination fixture",
      },
      "http://127.0.0.1:4173",
    );
    await f.service.cancel(record.id);
    await f.service.wait(record.id);
    expect(await f.service.get(record.id)).toMatchObject({
      state: "failed",
      code: "AGENT_TERMINATION_UNCONFIRMED",
    });
    const diagnostic = (await f.service.get(record.id)).diagnostic;
    expect(diagnostic).toContain("Sensitive fixture");
    expect(diagnostic).not.toContain(privateToken);
    await expect(f.tasks.cleanup(f.run.runId)).rejects.toThrow(
      "AGENT_TERMINATION_UNCONFIRMED",
    );
    await expect(f.tasks.project(f.run.runId)).rejects.toThrow(
      "AGENT_TERMINATION_UNCONFIRMED",
    );
  }, 120000);

  it("rejects unmanaged successful output, quarantines the workspace and preserves every offending byte", async () => {
    const f = await setup({
      async execute(context) {
        await writeFile(join(context.cwd, "outside.txt"), "unmanaged output");
      },
    });
    const before = await repositoryGuard(f.root),
      record = await f.service.start(
        f.run.runId,
        {
          requestId: randomUUID(),
          provider: "fake",
          prompt: "Invalid exit zero",
        },
        "http://127.0.0.1:4173",
      );
    await f.service.wait(record.id);
    const failed = await f.service.get(record.id);
    expect(failed.state).toBe("failed");
    expect(failed.code).toBe("AGENT_RESULT_INVALID");
    expect(await readFile(join(f.run.path, "outside.txt"), "utf8")).toBe(
      "unmanaged output",
    );
    await expect(f.tasks.project(f.run.runId)).rejects.toThrow(
      /AGENT_RESULT_INVALID/,
    );
    expect(await repositoryGuard(f.root)).toEqual(before);
  }, 120000);

  it("keeps two worktrees isolated and rejects foreign or revoked MCP credentials", async () => {
    const contexts: { token: string; id: string }[] = [];
    const adapter: AgentAdapter = {
      async execute(context) {
        contexts.push({
          token: context.mcp.token,
          id: context.mcp.url.split("/").at(-1)!,
        });
        await pause(10000, context.signal);
      },
    };
    const f = await setup(adapter),
      second = await f.tasks.start(f.registration.id, {
        goal: "Second isolated task",
      });
    const a = await f.service.start(
      f.run.runId,
      { requestId: randomUUID(), provider: "fake", prompt: "A" },
      "http://127.0.0.1:4173",
    );
    const b = await f.service.start(
      second.runId,
      { requestId: randomUUID(), provider: "fake", prompt: "B" },
      "http://127.0.0.1:4173",
    );
    const first = contexts.find((context) => context.id === a.id)!,
      other = contexts.find((context) => context.id === b.id)!;
    expect(() =>
      f.service.authenticated(b.id, "Bearer " + first.token),
    ).toThrow("CONTEXT_FORBIDDEN");
    expect(() =>
      f.service.authenticated(a.id, "Bearer " + "한".repeat(64)),
    ).toThrow("CONTEXT_FORBIDDEN");
    const knowledge = f.service.authenticated(a.id, "Bearer " + first.token);
    await expect(
      knowledge.call("entity.get", {
        entityId: "ent_overview",
        revisionId: "rev_overview_a",
        root: f.root,
      }),
    ).rejects.toThrow(/REQUEST_INVALID/);
    const read = (await knowledge.call("entity.get", {
      entityId: "ent_overview",
      revisionId: "rev_overview_a",
      view: "basis",
    })) as { scope: { runId: string; view: string } };
    expect(read.scope).toMatchObject({ runId: f.run.runId, view: "basis" });
    expect(other.token).not.toBe(first.token);
    await f.service.cancel(a.id);
    await f.service.cancel(b.id);
    await Promise.all([f.service.wait(a.id), f.service.wait(b.id)]);
    expect(() =>
      f.service.authenticated(a.id, "Bearer " + first.token),
    ).toThrow("CONTEXT_FORBIDDEN");
  }, 120000);
});
