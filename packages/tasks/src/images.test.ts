import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  indexFixture,
  removeIndexFixture,
} from "../../indexer/src/test-helpers.js";
import { loadProject } from "../../project-fs/src/project.js";
import { capturedSource } from "../../project-fs/src/files.js";
import { checkImageBudget } from "./agent-batch.js";
import { IntegrationService } from "./integration.js";
import { ManualService } from "./manual.js";
import { registerLocal } from "./projects.js";
import { TaskService } from "./service.js";
import { resumeContext } from "./resume-context.js";

function pngChunk(type: string, content: Buffer): Buffer {
  const data = Buffer.concat([Buffer.from(type), content]);
  const header = Buffer.alloc(4),
    trailer = Buffer.alloc(4);
  header.writeUInt32BE(content.length);
  trailer.writeUInt32BE(crc32(data));
  return Buffer.concat([header, data, trailer]);
}

function pixel(red: number) {
  const size = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", size),
    pngChunk("IDAT", deflateSync(Buffer.from([0, red, 34, 52]))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function illustration(index: number, size = 0) {
  const data = pixel(index);
  const bytes = size ? Buffer.concat([data.subarray(0, 33), pngChunk("crFt", Buffer.alloc(size - data.length - 12)),
    data.subarray(33)]) : data;
  return { source: capturedSource(String(index) + ".png", bytes), alt: "portrait" };
}

it("counts distinct PNG bytes across all items before publishing any proposal", async () => {
  const f = await indexFixture();
  try {
    const registration = await registerLocal(f.app, f.root), service = new ManualService(f.app);
    const { runId } = await service.tasks.start(registration.id, { goal: "Shared portraits" });
    const before = await service.tasks.project(runId);
    const binding = { source: null, baselineId: before.project.default_baseline_id };
    const first = illustration(1);
    const full = illustration(2, 8 * 1024 * 1024);
    const alias = { ...full, source: { ...full.source, path: "copy.png" } };
    checkImageBudget([[full], [alias]]);
    const group = Array.from({ length: 8 }, (_, i) => illustration(i + 3));
    checkImageBudget([group, group]);
    const request = { requestId: randomUUID(), expectedSnapshot: before.fingerprint,
      items: ["one", "two"].map(temporaryId => ({ temporaryId, title: temporaryId, body: temporaryId })) };
    const propose = (images: (typeof first)[][]) => service.executeAgentBatch(runId, request, binding, "fake", images);
    const limit = { diagnostics: [{ code: "SOURCE_SIZE_LIMIT", pointer: "/items/1" }] };
    await expect(service.executeAgent(runId, before.fingerprint, randomUUID(), { type: "revision", value: {
      title: "portrait", body: "portrait", baselineId: binding.baselineId, select: false,
      status: "draft", tags: [], references: [], extensions: {}, scope: {},
    } }, "fake", [first, full])).rejects.toThrow("SOURCE_SIZE_LIMIT");
    await expect(propose([[first], [full]])).rejects.toMatchObject(limit);
    await expect(propose([group, [first]])).rejects.toMatchObject(limit);
    expect((await service.tasks.project(runId)).fingerprint).toBe(before.fingerprint);
    const saved = await propose([[first], [first]]);
    expect(saved.items).toHaveLength(2);
    expect(saved.items[0]?.imagePaths).toEqual(["assets/craft/" + first.source.digest + ".png"]);
    expect(saved.items[1]?.imagePaths).toEqual(saved.items[0]?.imagePaths);
    const after = await service.tasks.project(runId);
    expect(await propose([[first], [first]])).toEqual(saved);
    expect((await service.tasks.project(runId)).fingerprint).toBe(after.fingerprint);
  } finally { await removeIndexFixture(f); }
}, 150000);

it("preserves an attached PNG through Git recovery, document approval and integration", async () => {
  const f = await indexFixture();
  try {
    const registration = await registerLocal(f.app, f.root),
      tasks = new TaskService(f.app);
    const run = await tasks.start(registration.id, {
      goal: "Document an illustration",
    });
    const data = pixel(122);
    const original = "Opening paragraph with preserved spacing  \n";
    await tasks.saveDraft(run.runId, "ui-draft.md", original, null);
    const snapshot = await tasks.project(run.runId),
      draftPath = `tasks/${run.taskId}/working/ui-draft.md`;
    const corrupted = Buffer.from(data);
    corrupted[42] = corrupted[42]! ^ 1;
    const digest = snapshot.files.get(draftPath)!.digest;
    await expect(
      tasks.attachImage(
        run.runId,
        corrupted.toString("base64"),
        "Opening illustration",
        digest,
      ),
    ).rejects.toThrow();
    await expect(
      tasks.attachImage(
        run.runId,
        data.toString("base64"),
        "Opening illustration",
        null,
      ),
    ).rejects.toThrow();
    const attached = await tasks.attachImage(
      run.runId,
      data.toString("base64"),
      "Opening illustration",
      digest,
    );
    expect(attached.path).toMatch(/^assets\/craft\/[a-f0-9]{64}\.png$/);
    const previous = (await tasks.run(run.runId)).run;
    const home = join(f.home, "recovered");
    const recovered = await registerLocal(home, f.root);
    const manual = new ManualService(home);
    const restored = await manual.tasks.resume(
      recovered.id,
      run.taskId,
      "refs/heads/" + previous.branch,
      previous.headCommit!,
    );
    const saved = await manual.tasks.project(restored.runId);
    const body = saved.files.get(draftPath)!.text!;
    expect(body).toBe(
      original + `\n![Opening illustration](${attached.path})\n`,
    );
    expect(saved.files.get(attached.path)!.contentBase64).toBe(
      data.toString("base64"),
    );
    const created = await manual.execute(
      restored.runId,
      (await manual.inspect(restored.runId)).snapshot,
      randomUUID(),
      {
        type: "revision",
        value: {
          title: "Illustrated rules",
          status: "approved",
          body,
          scope: {},
          references: [],
          extensions: {},
          tags: [],
          baselineId: "baseline_main",
          select: true,
        },
      },
    );
    await manual.execute(
      restored.runId,
      (await manual.inspect(restored.runId)).snapshot,
      randomUUID(),
      {
        type: "review",
        entityId: created.entityId!,
        revisionId: created.revisionId!,
        outcome: "accepted",
      },
    );
    const integrations = new IntegrationService(home);
    const prepared = await integrations.prepare(restored.runId, randomUUID(), [
      created.proposalId!,
    ]);
    expect(prepared.diff).toContain(attached.path);
    expect((await integrations.apply(prepared.id, prepared.token)).state).toBe(
      "applied",
    );
    expect(await readFile(join(f.root, attached.path))).toEqual(data);
    const project = await loadProject(f.root);
    expect(
      project.baselines.get("baseline_main")!.value.selected[created.entityId!],
    ).toBe(created.revisionId);
    expect(
      project.entities
        .get(created.entityId!)!
        .revisions.get(created.revisionId!)!.body,
    ).toBe(body);
    expect(
      (await resumeContext(tasks, run.runId)).changedInputs,
    ).toContainEqual({
      entityId: created.entityId,
      preservedRevision: null,
      currentRevision: created.revisionId,
    });
  } finally {
    await removeIndexFixture(f);
  }
}, 120_000);

it("isolates held work and resumes its checkpoint after interrupted partial integration", async () => {
  const f = await indexFixture();
  try {
    const registration = await registerLocal(f.app, f.root);
    const manual = new ManualService(f.app);
    const tasks = manual.tasks, integrations = new IntegrationService(f.app);
    const run = await tasks.start(registration.id, { goal: "Two illustrated proposals" });
    const { runId, taskId } = run;
    const shared = await tasks.attachImage(runId, pixel(22).toString("base64"), "shared", null);
    const held = await tasks.attachImage(runId, pixel(44).toString("base64"), "held", shared.digest);
    const draft = `tasks/${taskId}/working/ui-draft.md`;
    const input = { title: "Selected", status: "draft" as const, scope: {}, references: [], extensions: {}, tags: [],
      body: `Accepted body\n\n![shared](${shared.path})\n`, baselineId: "baseline_main", select: true };
    const first = await manual.execute(runId, (await tasks.project(runId)).fingerprint, randomUUID(), { type: "revision", value: input });
    const second = await manual.execute(runId, (await tasks.project(runId)).fingerprint, randomUUID(), { type: "revision",
      value: { ...input, title: "Private title", tags: ["private-tag"], body: input.body + `Private text\n\n![held](${held.path})\n` } });
    if (!first.proposalId || !second.proposalId || !second.entityId || !second.revisionId) throw Error("Missing proposal");
    const a = first.proposalId, b = second.proposalId;
    const review = await manual.execute(runId, (await tasks.project(runId)).fingerprint, randomUUID(),
      { type: "review", entityId: second.entityId, revisionId: second.revisionId, outcome: "changes_requested" });
    if (!review.reviewId) throw Error("Missing review");
    await tasks.saveDraft(runId, "ui-draft.md", "Unpublished edits", held.digest);
    await manual.execute(runId, (await tasks.project(runId)).fingerprint, randomUUID(),
      { type: "disposition", proposalId: b, disposition: "hold" });
    await expect(integrations.prepare(runId, randomUUID(), [a, b])).rejects.toThrow(/PROPOSAL_SET_CHANGED/);
    const stale = await integrations.prepare(runId, randomUUID(), [a]);
    await manual.execute(runId, (await tasks.project(runId)).fingerprint, randomUUID(),
      { type: "disposition", proposalId: b, disposition: "rework" });
    await expect(integrations.apply(stale.id, stale.token)).rejects.toThrow(/BASE_CHANGED/);
    const preview = await integrations.prepare(runId, randomUUID(), [a]);
    expect(preview.diff).toContain("Accepted body");
    expect(preview.diff).not.toMatch(/Private|private-tag|Unpublished/);
    expect(preview.diff).not.toContain(b);
    await expect(integrations.apply(preview.id, preview.token, phase =>
      phase === "target_staged" ? Promise.reject(Error("interrupt")) : Promise.resolve())).rejects.toThrow("interrupt");
    await new IntegrationService(f.app).apply(preview.id, preview.token);
    const target = await loadProject(f.root);
    expect(target.files.has(shared.path)).toBe(true);
    expect(target.files.has(held.path)).toBe(false);
    expect(target.files.has(draft)).toBe(false);
    expect(target.files.has(`reviews/${review.reviewId}.yaml`)).toBe(false);
    expect(target.entities.has(second.entityId)).toBe(false);
    const taskPath = `tasks/${taskId}/task.yaml`;
    expect(target.documents.get(taskPath)).toMatchObject({ status: "paused", consumed_proposals: [a] });
    const resumed = await tasks.resume(registration.id, taskId, "refs/heads/" + run.branch, preview.sourceCommit);
    const inspection = await manual.inspect(resumed.runId);
    expect(inspection.integrated).toBe(false);
    expect(inspection.dispositions).toEqual({ [a]: "integrated", [b]: "rework" });
    const saved = await tasks.project(resumed.runId);
    expect(saved.files.get(draft)?.text).toBe("Unpublished edits");
    expect(saved.files.has(held.path)).toBe(true);
    await expect(integrations.prepare(resumed.runId, randomUUID(), [a])).rejects.toThrow(/PROPOSAL_ALREADY_CONSUMED/);
    await manual.execute(resumed.runId, inspection.snapshot, randomUUID(), { type: "disposition", proposalId: b, disposition: "include" });
    const next = await integrations.prepare(resumed.runId, randomUUID(), [b]);
    await integrations.apply(next.id, next.token);
    const result = await loadProject(f.root);
    expect(result.files.has(held.path)).toBe(true);
    expect(result.documents.get(taskPath)).toMatchObject({ status: "integrated", consumed_proposals: [a, b] });
    expect((await manual.inspect(resumed.runId)).integrated).toBe(true);
  } finally {
    await removeIndexFixture(f);
  }
}, 180_000);
