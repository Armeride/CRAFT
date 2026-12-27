import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { RunKnowledge } from "../packages/agent-core/src/knowledge.js";
import { AgentService } from "../packages/agent-core/src/service.js";
import { detectAgent } from "../packages/agent-core/src/detect.js";
import type { QueryScope } from "../packages/domain/src/analysis.js";
import { exactRevision, revisionKey } from "../packages/domain/src/model.js";
import { repositoryGuard } from "../packages/git-workspace/src/worktree.js";
import { isRevisionPair } from "../packages/indexer/src/types.js";
import { ProjectIndex } from "../packages/indexer/src/service.js";
import { commitFixture, indexFixture, removeIndexFixture } from "../packages/indexer/src/test-helpers.js";
import { sourceFromChange } from "../packages/project-fs/src/changes.js";
import { captureFiles, fingerprint, hash, newId } from "../packages/project-fs/src/files.js";
import { loadCommittedProject } from "../packages/project-fs/src/git-baseline.js";
import { loadProject } from "../packages/project-fs/src/project.js";
import { importDocuments, preflightImport } from "../packages/tasks/src/import.js";
import { importedBody } from "../packages/tasks/src/import-map.js";
import { IntegrationService } from "../packages/tasks/src/integration.js";
import { ManualService } from "../packages/tasks/src/manual.js";
import type { ManualCommand, ManualResult } from "../packages/tasks/src/manual-contracts.js";
import { registerLocal } from "../packages/tasks/src/projects.js";
import { bindSelection } from "../packages/tasks/src/section-edits.js";
import { prepareChapters } from "./review-chapters.js";

type Pair = { entityId: string; revisionId: string };
type Proposal = Pair & { proposalId: string };
const pair = ({ entityId, revisionId }: Pair) => ({ entityId, revisionId });

function proposal(item?: ManualResult): Proposal {
  if (!item?.entityId || !item.revisionId || !item.proposalId) throw Error("Missing proposal");
  return { entityId: item.entityId, revisionId: item.revisionId, proposalId: item.proposalId };
}

async function prepare(f: Awaited<ReturnType<typeof indexFixture>>, files: Record<string, string>, narrative: boolean) {
  const { app, root } = f;
  if (narrative) await prepareChapters(root);
  const paths = Object.keys(files);
  await Promise.all(Object.entries(files).map(([path, text]) => writeFile(join(root, path), text)));
  await commitFixture(root);
  const source = await registerLocal(app, root);
  const manual = new ManualService(app), tasks = manual.tasks;
  const old = await tasks.start(source.id, { goal: "기존 작업" });
  const editor = JSON.stringify({ title: "기존 편집 내용", body: "아직 검토 중" });
  await tasks.saveDraft(old.runId, "ui-editor.json", editor, null);
  await tasks.saveDraft(old.runId, "ui-draft.md", "기존 원고", null);
  const saved = (await tasks.project(old.runId)).fingerprint;
  const before = await repositoryGuard(root);
  const original = fingerprint(await captureFiles(root, false));
  const plan = await preflightImport(app, source.id, paths, "실증", narrative, before.commit);
  expect(plan).toMatchObject({ commit: before.commit, workingChanges: [], excluded: [] });
  const operation = await importDocuments(app, source.id, paths, "실증", narrative, plan.review);
  const imported = await loadProject(operation.path);
  function document(path: string) {
    const pin = plan.documents.find(doc => doc.path === path);
    if (!pin) throw Error("Missing source " + path);
    return pin;
  }
  for (const [path, text] of Object.entries(files)) {
    const pin = document(path);
    expect(pin.markers[0]).toMatchObject({ line: 1, bodyLine: 3 });
    const body = exactRevision(imported, pin.entityId, pin.revisionId).body;
    expect(body).toBe(importedBody(path, text));
    expect(hash(body)).toBe(pin.bodyDigest);
  }
  const baseline = [...imported.baselines.values()].find(({ value }) =>
    plan.documents.every(doc => value.selected[doc.entityId] === doc.revisionId));
  if (!baseline) throw Error("Missing import baseline");
  const baselineId = baseline.value.id;
  const target = await registerLocal(app, operation.path);
  const run = await tasks.start(target.id, { goal: "선택 통합", baselineId });
  const { runId } = run;
  const current = () => tasks.project(runId);
  const execute = async (command: ManualCommand) =>
    manual.execute(runId, (await current()).fingerprint, randomUUID(), command);
  async function verifyOriginal() {
    expect(await repositoryGuard(root)).toEqual(before);
    expect(fingerprint(await captureFiles(root, false))).toBe(original);
    const reopened = await new ManualService(app).inspect(old.runId);
    expect(reopened.snapshot).toBe(saved);
    expect(reopened.editor.text).toBe(editor);
  }
  return { app, home: f.home, path: operation.path, target, baselineId, imported, run, runId, manual,
    tasks, current, execute, integrations: new IntegrationService(app), document, verifyOriginal };
}

type Case = Awaited<ReturnType<typeof prepare>>;

function scenario(name: string, fixture: string, files: Record<string, string>, exercise: (c: Case) => Promise<void>) {
  it(name, async () => {
    const f = await indexFixture(fixture);
    try {
      const c = await prepare(f, files, fixture === "narrative");
      await exercise(c);
      await c.verifyOriginal();
    } finally { await removeIndexFixture(f); }
  }, 240_000);
}

async function verifyIndex(c: Case, chosen: Proposal, body: string, text: string, scope?: QueryScope) {
  const index = await ProjectIndex.registered(c.app, c.target.id);
  const options = { scopeToken: index.scopeToken, baselineId: c.baselineId };
  async function read() {
    const exact = await index.query("exact", pair(chosen), options);
    const analysis = await index.query("analyze", {}, options);
    const search = await index.query<{ hits: Pair[] }>("search", { text }, scope ? { ...options, scope } : options);
    expect(exact.data).toMatchObject({ body, selected: true });
    expect(search.data.hits.map(pair)).toContainEqual(pair(chosen));
    return { exact: exact.data, analysis: analysis.data, search: search.data };
  }
  try {
    const before = await read();
    await index.rebuild(index.scopeToken, { full: true });
    expect(await read()).toEqual(before);
  } finally { await index.close(); }
}

async function review(c: Case, chosen: Proposal, path: string, body: string): Promise<[string, string]> {
  const { reviewId } = await c.execute({ type: "review", ...pair(chosen), outcome: "accepted" });
  const { baselineId, runId, manual } = c;
  const { reviewSnapshot } = await manual.inspect(runId);
  const detail = await manual.proposal(runId, chosen.proposalId, { baselineId, change: 0, snapshot: reviewSnapshot });
  expect(detail.body).toBe(body);
  expect(detail.sources.map(s => s.imported?.document)).toContainEqual(c.document(path));
  expect(detail.decisions).toMatchObject([{ current: true, review: { id: reviewId, outcome: "accepted" } }]);
  const selection = await c.execute({ type: "select", baselineId, ...pair(chosen) });
  if (!selection.proposalId) throw Error("Missing selection");
  return [chosen.proposalId, selection.proposalId];
}

async function selectedEdit(c: Case, source: Pair, draft: string, old: string, replacement: string,
  beforeWrite?: (knowledge: RunKnowledge) => Promise<void>) {
  const { runId, run, baselineId, app } = c;
  expect(draft).toContain(old);
  const start = Array.from(draft.slice(0, draft.indexOf(old))).length;
  const range = { start, end: start + Array.from(old).length };
  const snapshot = await c.current(), draftDigest = hash(draft);
  const selection = bindSelection(snapshot, run.taskId, baselineId, source, { ...source, ...range, draftDigest });
  const now = new Date().toISOString();
  const k = new RunKnowledge(app, {
    version: 1, id: newId("agent"), provider: "fake", runId, registrationId: run.registrationId,
    installationVersion: null, requestDigest: "", state: "running", prompt: "", message: "", events: [],
    lastSequence: 0, pending: null, source, baselineId, createdAt: now, updatedAt: now, selection,
  });
  await k.initialize();
  try {
    const propose = (offsets: typeof range, digest: string) => k.call("changes.propose", {
      requestId: randomUUID(), expectedSnapshot: snapshot.fingerprint, draftDigest,
      edits: [{ ...offsets, digest, replacement }],
    });
    const outside = { start: 0, end: 2 };
    await k.call("context.read", { target: "draft", range: outside });
    await expect(propose(outside, hash("직접"))).rejects.toThrow("EDIT_SCOPE_FORBIDDEN");
    expect((await c.current()).fingerprint).toBe(snapshot.fingerprint);
    await expect(k.call("context.read", { target: "draft", range })).resolves.toMatchObject({ rangeDigest: hash(old) });
    await beforeWrite?.(k);
    const result = await propose(range, hash(old));
    if (!isRevisionPair(result) || !("proposalId" in result) || typeof result.proposalId !== "string")
      throw Error("Missing selected revision");
    return { ...pair(result), proposalId: result.proposalId };
  } finally { await k.close(); }
}

async function draftFor(c: Case, source: Pair, alternate: string) {
  const parent = exactRevision(c.imported, source.entityId, source.revisionId);
  const held = proposal(await c.execute({ type: "revision", value: {
    entityId: source.entityId, parentRevision: source.revisionId, baselineId: c.baselineId, select: false,
    title: "보류", status: "draft", scope: {}, references: [], extensions: {}, tags: [], body: alternate,
  } }));
  await c.execute({ type: "disposition", proposalId: held.proposalId, disposition: "hold" });
  const draft = "직접 고친 문단 🌊\n" + parent.body;
  await c.tasks.saveDraft(c.runId, "ui-context.json", JSON.stringify({ version: 1, source }), null);
  await c.tasks.saveDraft(c.runId, "ui-draft.md", draft, null);
  return draft;
}

async function verifyChapters(c: Case) {
  const index = await ProjectIndex.registered(c.app, c.target.id);
  const view = (sceneId: string) => ({
    scopeToken: index.scopeToken, baselineId: c.baselineId,
    perspective: { kind: "character", story: { sequenceId: "seq_main", sceneId, boundary: "after",
      characterId: "ent_abcde", mode: "working" } },
  } as const);
  try {
    const early = view("ent_third");
    const story = await index.query("story", {}, early);
    expect(story.data).toMatchObject({ disclosures: [{ attitude: "believes", text: "열쇠를 잃어버렸다." }] });
    const catalog = await index.query("catalog", {}, early);
    const search = await index.query("search", { text: "열쇠" }, early);
    expect(search.data).toMatchObject({ hits: [{ snippet: "열쇠를 잃어버렸다." }] });
    expect(JSON.stringify([story.data, catalog.data, search.data])).not.toMatch(/도둑|도난|장갑|자백/);
    const late = await index.query("search", { text: "열쇠" }, view("ent_fifth"));
    expect(late.data).toMatchObject({ hits: [{ snippet: "붉은 장갑이 열쇠 도난의 단서였다." }] });
  } finally { await index.close(); }
}

scenario("protects future knowledge and preserves the author's paragraphs on re-selection", "narrative", {
  "third.md": "# 빈 주머니\n주머니를 뒤졌다.\n어디 갔지?\n비가 왔다.",
  "fifth.md": "# 도둑의 자백\n붉은 장갑이 단서였다.",
}, async c => {
  await verifyChapters(c);
  const source = pair(c.document("third.md"));
  const draft = await draftFor(c, source, "보류한 엔딩");
  const updated = draft.replace("어디 갔지?", "분명 여기였는데.");
  await expect(selectedEdit(c, source, draft, "어디 갔지?", "이전 제안", () =>
    c.tasks.saveDraft(c.runId, "ui-draft.md", updated, hash(draft)))).rejects.toThrow("BASE_CHANGED");
  const replacement = "열쇠를 떨어뜨렸나 봐.";
  const chosen = await selectedEdit(c, source, updated, "분명 여기였는데.", replacement);
  const body = updated.replace("분명 여기였는데.", replacement);
  const ids = await review(c, chosen, "third.md", body);
  const stale = await c.integrations.prepare(c.runId, randomUUID(), ids);
  await c.tasks.saveDraft(c.runId, "ui-draft.md", body + "\n검토 중 메모", hash(body));
  await c.tasks.checkpoint(c.runId);
  await expect(c.integrations.apply(stale.id, stale.token)).rejects.toThrow("BASE_CHANGED");
  expect((await repositoryGuard(c.path)).commit).toBe(stale.target.commit);
  const preview = await c.integrations.prepare(c.runId, randomUUID(), ids);
  expect(preview.diff).not.toMatch(/도둑|장갑|보류한 엔딩|이전 제안|검토 중 메모/);
  await c.integrations.apply(preview.id, preview.token);
  await verifyIndex(c, chosen, body, "떨어뜨렸나");
});

scenario("cites both inputs without changing coefficients or the other mode", "game-design", {
  "solo.md": "# 소비 규칙\n[표](cost.md#수치) [본문](order.md#순서)\n비용 = 12 × 2 - 3\n계산한다.",
  "team.md": "# 소비 규칙\n협력 전용 예시 = 99",
  "cost.md": "# 수치\n| 기본 | 배율 | 할인 |\n|---|---|---|\n| 12 | 2 | 3 |",
  "order.md": "# 순서\n배율 적용 후 할인",
}, async c => {
  const solo = c.document("solo.md"), source = pair(solo);
  expect(solo.links).toMatchObject(["cost.md", "order.md"].map(path => ({
    status: "resolved", target: { ...pair(c.document(path)), line: 1, bodyLine: 3 },
  })));
  const draft = await draftFor(c, source, "미채택 계수 1.75");
  const explanation = "기본값에 배율을 곱한 뒤 할인을 뺀다. [수치](cost.md#수치) [순서](order.md#순서)";
  const chosen = await selectedEdit(c, source, draft, "계산한다.", explanation, async k => {
    const table = await k.call("context.read", { target: pair(c.document("cost.md")) });
    const rule = await k.call("context.read", { target: pair(c.document("order.md")) });
    expect(JSON.stringify(table)).toContain("| 12 | 2 | 3 |");
    expect(JSON.stringify(rule)).toContain("배율 적용 후 할인");
  });
  const body = draft.replace("계산한다.", explanation);
  const ids = await review(c, chosen, solo.path, body);
  const preview = await c.integrations.prepare(c.runId, randomUUID(), ids);
  expect(preview.diff).toContain("+비용 = 12 × 2 - 3");
  expect(preview.diff).toContain(explanation);
  expect(preview.diff).not.toMatch(/협력 전용|미채택 계수|1\.75/);
  const candidate = await loadCommittedProject(c.path, preview.candidateCommit);
  const team = c.document("team.md");
  expect(candidate.entities.get(team.entityId)).toEqual(c.imported.entities.get(team.entityId));
  expect(exactRevision(candidate, chosen.entityId, chosen.revisionId).body).toBe(body);
  await c.integrations.apply(preview.id, preview.token);
  await verifyIndex(c, chosen, body, "기본값에", { platform: "pc", mode: "pve" });
});

async function readAfterSwitch(app: string, runId: string, pilot: Proposal, edits: string, imagePath: string,
  resumeTarget: string) {
  const agent = new AgentService(app, {
    detect: async (provider, cwd) => ({ ...(await detectAgent("fake", cwd)), provider }),
    adapters: {
      claude: {
        execute: async context => {
          const draft = await context.tool("context.read", { target: "draft" });
          expect(JSON.stringify(draft)).toContain(edits);
          const result = await context.tool("entity.get", pair(pilot));
          expect(result).toMatchObject({ data: { ...pair(pilot), selected: false } });
          expect(JSON.stringify(result)).toContain(imagePath);
        },
      },
    },
  });
  const input = { provider: "claude", prompt: "보류한 인물과 편집 메모 확인" } as const;
  const endpoint = "http://127.0.0.1:4173";
  await expect(agent.start(runId, { ...input, requestId: randomUUID() }, endpoint))
    .rejects.toThrow("RESUME_TARGET_CHANGED");
  const started = await agent.start(runId, { ...input, requestId: randomUUID(), resumeTarget }, endpoint);
  await agent.wait(started.id);
  const result = await agent.get(started.id);
  expect(result.state, result.diagnostic).toBe("completed");
}

scenario("resumes only pending sourcebook work with its private attachment after interrupted integration", "valid-minimal", {
  "captain.md": "# 선장\n항해를 지휘한다.",
  "pilot.md": "# 도선사\n암초를 피한다.",
  "crew.md": "# 동료\n두 사람은 한 배에 탔다.",
}, async c => {
  const { manual, integrations, runId, baselineId } = c;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=", "base64");
  const image = sourceFromChange("assets/craft/" + hash(png) + ".png", png);
  function cite(path: string) {
    const { entityId, revisionId } = c.document(path);
    return { reference_id: "ref_source", relation: "cites", propagation: "none", update_policy: "pinned",
      target: { entity_id: entityId, revision_id: revisionId } } as const;
  }
  const related = (temporaryId: string) => ({
    reference_id: "ref_" + temporaryId, relation: "related_to", propagation: "none", update_policy: "pinned",
    target: { temporaryId },
  } as const);
  const body = "선장은 원양항해를 지휘한다.";
  const batch = await manual.executeAgentBatch(runId, {
    requestId: randomUUID(), expectedSnapshot: (await c.current()).fingerprint,
    items: [
      { temporaryId: "captain", title: "선장", body, references: [cite("captain.md")] },
      { temporaryId: "pilot", title: "도선사", body: "숨은 암초를 피한다.", references: [cite("pilot.md")] },
      { temporaryId: "crew", title: "동료", body: "같은 배에서 일한다.",
        references: [cite("crew.md"), related("captain"), related("pilot")] },
    ],
  }, { baselineId, source: null }, "fake", [[], [{ source: image, alt: "비공개 초상" }], []]);
  const chosen = proposal(batch.items[0]), pilot = proposal(batch.items[1]), crew = proposal(batch.items[2]);
  await c.execute({ type: "disposition", proposalId: pilot.proposalId, disposition: "hold" });
  const ids = await review(c, chosen, "captain.md", body);
  await expect(integrations.prepare(runId, randomUUID(), [...ids, crew.proposalId])).rejects.toMatchObject({
    diagnostics: [{ code: "PROPOSAL_REQUIRED", params: { target: revisionKey(pilot.entityId, pilot.revisionId) } }],
  });
  const edits = "관계에 관한 개인 메모";
  await c.tasks.saveDraft(runId, "ui-draft.md", edits, hash("같은 배에서 일한다."));
  await c.execute({ type: "disposition", proposalId: crew.proposalId, disposition: "rework" });
  const preview = await integrations.prepare(runId, randomUUID(), ids);
  expect(preview.diff).not.toMatch(/숨은 암초|비공개 초상|같은 배에서|개인 메모/);
  const candidate = await loadCommittedProject(c.path, preview.candidateCommit);
  expect(candidate.files.has(image.path)).toBe(false);
  expect(candidate.entities.has(pilot.entityId)).toBe(false);
  expect(candidate.entities.has(crew.entityId)).toBe(false);
  await expect(integrations.apply(preview.id, preview.token, phase =>
    phase === "target_staged" ? Promise.reject(Error("interrupt")) : Promise.resolve())).rejects.toThrow("interrupt");
  const recovery = new IntegrationService(c.app);
  expect((await recovery.pending(c.target.id))?.id).toBe(preview.id);
  await recovery.apply(preview.id, preview.token);
  expect(await recovery.pending(c.target.id)).toBeNull();
  expect((await repositoryGuard(c.path)).commit).toBe(preview.candidateCommit);
  await verifyIndex(c, chosen, body, "원양항해");

  const fresh = join(c.home, "새 앱");
  const registration = await registerLocal(fresh, c.path);
  const next = new ManualService(fresh);
  const resumed = await next.tasks.resume(registration.id, c.run.taskId, "refs/heads/" + c.run.branch, preview.sourceCommit);
  const inspection = await next.inspect(resumed.runId);
  expect(inspection.dispositions).toEqual({
    [chosen.proposalId]: "integrated", [ids[1]]: "integrated", [crew.proposalId]: "rework", [pilot.proposalId]: "hold",
  });
  const snapshot = await next.tasks.project(resumed.runId);
  expect(snapshot.files.get("tasks/" + c.run.taskId + "/working/ui-draft.md")?.text).toBe(edits);
  expect(snapshot.files.get(image.path)?.digest).toBe(hash(png));
  const held = await next.proposal(resumed.runId, pilot.proposalId, { change: 0, baselineId, snapshot: inspection.reviewSnapshot });
  expect(held.body).toContain("숨은 암초");
  expect(held.body).toContain(image.path);
  expect(held.sources[0]?.imported?.document).toEqual(c.document("pilot.md"));
  await readAfterSwitch(fresh, resumed.runId, pilot, edits, image.path, preview.candidateCommit);
  expect((await next.inspect(resumed.runId)).dispositions).toEqual(inspection.dispositions);
  await expect(new IntegrationService(fresh).prepare(resumed.runId, randomUUID(), ids))
    .rejects.toThrow("PROPOSAL_ALREADY_CONSUMED");
});
