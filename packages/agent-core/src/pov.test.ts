import { randomUUID } from "node:crypto";
import { writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { AgentService } from "./service.js";
import { detectAgent } from "./detect.js";
import { claudePermissionHandler } from "./claude.js";
import {
  indexFixture,
  removeIndexFixture,
  commitFixture,
} from "../../indexer/src/test-helpers.js";
import { loadProject } from "../../project-fs/src/project.js";
import { objectFile, rawObject } from "../../project-fs/src/content.js";
import {
  dependencyManifestDigest,
  semanticDigest,
} from "../../project-fs/src/changes.js";
import { registerLocal } from "../../tasks/src/projects.js";
import { ManualService } from "../../tasks/src/manual.js";
import { resumeContext } from "../../tasks/src/resume-context.js";
import { changeFollowUp, preview } from "../../tasks/src/handoff.js";
import type { Task } from "../../schema/src/generated.js";
import type { ProviderId } from "./contracts.js";
import type { Perspective } from "../../domain/src/story-contracts.js";

it("binds a restricted Claude task to reviewed basis disclosures and denies raw filesystem and MCP reads", async () => {
  const f = await indexFixture("narrative");
  const endpoint = "http://127.0.0.1:4173";
  const secret = "UNPUBLISHED_PASSAGE_BODY";
  const perspective: Perspective = {
    kind: "reader",
    story: {
      sequenceId: "seq_main",
      sceneId: "ent_scene",
      boundary: "after",
      mode: "confirmed",
    },
  };
  const service = new AgentService(f.app, {
    detect: async (provider: ProviderId, cwd: string) => ({
      ...(await detectAgent("fake", cwd)),
      provider,
    }),
    adapters: {
      claude: {
        execute: async (context) => {
          expect(context.profile).toBe("pov");
          expect(context.cwd).not.toContain(f.root);
          expect(await readdir(context.cwd)).toEqual([]);
          expect(context.prompt).toContain("왕궁에 비밀 통로가 있다.");
          expect(context.prompt).not.toMatch(
            /UNPUBLISHED|ent_passage|entity_worktree_only|decisionHistory|review_pov_reveal|handoff|PRIVATE_FOLLOW_UP/,
          );
          const canUse = claudePermissionHandler(context);
          const permission = {
            signal: context.signal,
            toolUseID: "read_1",
            requestId: "permission_1",
            suggestions: [],
          };
          expect(
            await canUse(
              "Read",
              { file_path: join(f.root, "project.yaml") },
              permission,
            ),
          ).toMatchObject({ behavior: "deny" });
          expect(
            await canUse("Bash", { command: "read" }, permission),
          ).toMatchObject({ behavior: "deny" });
          await expect(context.tool("context.build", { mode: "brief" })).rejects.toThrow("CONTEXT_FORBIDDEN");
          expect(await context.tool("context.build", {})).toMatchObject({
            context: { perspective: "reader" },
          });
          await expect(context.tool("context.read", { target: "baseline", terms: [secret] })).rejects.toThrow("REQUEST_INVALID");
          await expect(context.tool("context.read", { target: "draft" })).rejects.toThrow("REQUEST_INVALID");
          const evidence = { kind: "scene" };
          const chosen = await context.tool("knowledge.search", { text: "왕궁", evidence });
          expect(chosen).toMatchObject({ data: { required: [{ kind: "disclosure", reasons: ["disclosure"] }] } });
          expect(JSON.stringify(chosen)).not.toMatch(/UNPUBLISHED|ent_passage|rev_passage|entity_worktree_only|왕궁/);
          const hidden = await context.tool("knowledge.search", { text: secret, evidence });
          expect(hidden).toMatchObject({ data: { required: [], related: [], omitted: { missing: [{ reason: "no_match" }] } } });
          expect(JSON.stringify(hidden)).not.toContain(secret);
          const overrides = [{ scope: {} }, { evidence: { ...evidence, story: perspective.story } }, { limit: 1 }];
          await Promise.all(overrides.map(extra =>
            expect(context.tool("knowledge.search", { text: "왕궁", evidence, ...extra })).rejects.toThrow("REQUEST_INVALID")));
          const search = await context.tool("knowledge.search", { text: secret });
          expect(search).toMatchObject({ data: { hits: [] } });
          expect(search).not.toHaveProperty("snapshot");
          expect(search).not.toHaveProperty("files");
          expect(JSON.stringify(search)).not.toContain(secret);
          await expect(context.tool("entity.getMany", { targets: [] })).rejects.toThrow("REQUEST_INVALID");
          await expect(context.tool("changes.proposeBatch", {})).rejects.toThrow("REQUEST_INVALID");
          await expect(
            context.tool("context.build", { view: "working" }),
          ).rejects.toThrow("CONTEXT_FORBIDDEN");
          await expect(
            context.tool("entity.get", {
              entityId: "ent_passage",
              revisionId: "rev_passage_a",
            }),
          ).rejects.toThrow("CONTEXT_FORBIDDEN");
          await expect(context.tool("context.coverage", {})).rejects.toThrow("REQUEST_INVALID");
          await expect(context.tool("project.validate", {})).rejects.toThrow(
            "REQUEST_INVALID",
          );
          await expect(context.tool("external.call", {})).rejects.toThrow(
            "REQUEST_INVALID",
          );
          await context.emit({
            type: "message.delta",
            text: "Safe writing response",
          });
        },
      },
    },
  });
  try {
    const original = await loadProject(f.root);
    for (const row of original.entities.values())
      for (const revision of row.revisions.values()) {
        await writeFile(
          join(f.root, revision.path),
          objectFile(revision.path, { ...revision.meta, status: "approved" })
            .text!,
        );
      }
    const fact = original.entities
      .get("ent_passage")!
      .revisions.get("rev_passage_a")!;
    await writeFile(join(f.root, fact.bodyPath), secret);
    const ready = await loadProject(f.root);
    const reveal = ready.entities
      .get("ent_reveal")!
      .revisions.get("rev_reveal_a")!;
    const review = objectFile("reviews/review_pov_reveal.yaml", {
      id: "review_pov_reveal",
      subject: { entity_id: "ent_reveal", revision_id: "rev_reveal_a" },
      semantic_model_version: 1,
      subject_semantic_digest: semanticDigest(
        ready,
        "ent_reveal",
        "rev_reveal_a",
      ),
      dependency_manifest_digest: dependencyManifestDigest(
        ready,
        "ent_reveal",
        "rev_reveal_a",
      ),
      scope: reveal.meta.scope,
      outcome: "accepted",
      reviewer: { id: "fixture", type: "user" },
      created_at: "2026-11-19T00:00:00Z",
    });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(f.root, "reviews"), { recursive: true });
    await writeFile(join(f.root, review.path), review.text!);
    await commitFixture(f.root);
    const registered = await registerLocal(f.app, f.root);
    const run = await service.tasks.start(registered.id, { goal: "POV draft" });
    const manual = new ManualService(f.app);
    const pin = await manual.execute(run.runId, (await service.tasks.project(run.runId)).fingerprint, randomUUID(), {
      type: "revision", value: {
        entityId: "ent_passage", parentRevision: "rev_passage_a", title: "UNPUBLISHED_TITLE", body: secret,
        status: "draft", scope: {}, extensions: fact.meta.extensions, references: [], tags: [],
        baselineId: ready.project.default_baseline_id, select: false,
      },
    });
    if (!pin.revisionId) throw Error("Expected a private revision");
    await manual.execute(run.runId, (await service.tasks.project(run.runId)).fingerprint, randomUUID(), {
      type: "review", entityId: "ent_passage", revisionId: pin.revisionId, outcome: "accepted",
    });
    const working = await service.tasks.project(run.runId);
    const task = rawObject<Task>(working.files, 'tasks/' + run.taskId + '/task.yaml');
    const { passage } = preview(working, task, { entityId: "ent_passage", revisionId: pin.revisionId, start: 0, end: 1 });
    await changeFollowUp(service.tasks, run.runId, { action: 'add', checkpointId: task.latest_checkpoint,
      expectedDigest: null, passage, text: 'PRIVATE_FOLLOW_UP' });
    expect((await resumeContext(service.tasks, run.runId)).decisionHistory.rows[0]).toMatchObject({
      title: "UNPUBLISHED_TITLE", sources: ["ent_passage/rev_passage_a"],
    });
    await service.tasks.saveDraft(
      run.runId,
      "ui-draft.md",
      "entity_worktree_only " + secret,
      null,
    );
    const start = {
      requestId: randomUUID(),
      prompt: "Write a description from the reader perspective.",
      perspective,
    };
    await expect(
      service.start(run.runId, { ...start, provider: "codex" }, endpoint),
    ).rejects.toThrow("POV_PROFILE_UNAVAILABLE");
    await expect(service.start(run.runId, {
      ...start, requestId: randomUUID(), provider: "claude",
      selection: { entityId: "ent_reveal", revisionId: "rev_reveal_a", start: 0, end: 1, draftDigest: "0".repeat(64) },
    }, endpoint)).rejects.toThrow("POV_PROFILE_UNAVAILABLE");
    const executing = await service.start(
      run.runId,
      { ...start, provider: "claude" },
      endpoint,
    );
    await service.wait(executing.id);
    const result = await service.get(executing.id);
    expect(result.state, result.diagnostic).toBe("completed");
    expect(result.message).toBe("Safe writing response");
    expect(result.perspective).toEqual(perspective);
  } finally {
    await service.close();
    await removeIndexFixture(f);
  }
}, 100_000);
