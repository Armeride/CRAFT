import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import type { Revision, SnapshotTarget } from "../../domain/src/model.js";
import { commitFixture, indexFixture, removeIndexFixture } from "../../indexer/src/test-helpers.js";
import { perspectiveQuery } from "../../indexer/src/perspective.js";
import { selectDisclosures, selectEvidence } from "../../indexer/src/evidence.js";
import type { EvidenceSelection } from "../../indexer/src/evidence.js";
import { ProjectIndex } from "../../indexer/src/service.js";
import { analysisOf } from "../../tasks/src/manual.js";
import { objectFile } from "../../project-fs/src/content.js";
import { dependencyManifestDigest, semanticDigest } from "../../project-fs/src/changes.js";
import { hash, newId } from "../../project-fs/src/files.js";
import { loadProject } from "../../project-fs/src/project.js";
import { registerLocal } from "../../tasks/src/projects.js";
import { TaskService } from "../../tasks/src/service.js";
import { RunKnowledge } from "./knowledge.js";
import { serializeToolResult } from "./metrics.js";

const story = { sequenceId: "seq_main", sceneId: "ent_scene", characterId: "ent_abcde", boundary: "after", mode: "working" } as const;
const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
const rule = { entityId: "ent_dodge", revisionId: "rev_dodge_b" };
const scope = { platform: "pc", mode: "pve" };
const cases = [
  { fixture: "narrative", text: "통로", evidence: { kind: "scene", story },
    required: ["ent_scene", "ent_abcde", "ent_knowledge", "ent_movement"], related: ["ent_passage"] },
  { fixture: "valid-minimal", text: "등대", evidence: { kind: "sourcebook", target: source },
    required: ["ent_overview", "ent_captain", "ent_port", "ent_ruling", "ent_option"], related: ["ent_watch", "ent_tower"] },
  { fixture: "game-design", text: "회피", evidence: { kind: "game", target: rule },
    required: ["ent_dodge", "ent_stamina", "ent_modifier", "ent_observation"], related: ["ent_guide", "ent_example"] },
];

async function yaml(root: string, path: string, value: unknown) {
  await mkdir(join(root, dirname(path)), { recursive: true });
  await writeFile(join(root, path), Buffer.from(objectFile(path, value).contentBase64, "base64"));
}

function reverse(target: SnapshotTarget): Revision["references"] {
  return [{ reference_id: "ref_parent", target, relation: "related_to", propagation: "none", update_policy: "pinned" }];
}

async function prepare(root: string, fixture: string, crowded = false) {
  const project = await loadProject(root);
  const baseline = project.baselines.get("baseline_main");
  if (!baseline) throw new Error("Missing fixture baseline");
  const selected = { ...baseline.value.selected };
  async function add(name: string, title: string, body: string, fields: Partial<Revision> = {}, kind = "document") {
    const id = "ent_" + name, revision = "rev_" + name + "_a";
    const path = "entities/" + id + "/revisions/" + revision + "/";
    await yaml(root, "entities/" + id + "/entity.yaml", { id, kind });
    await yaml(root, path + "meta.yaml", {
      entity_id: id, revision_id: revision, title, parents: [], scope: {}, status: "draft", references: [],
      created_at: "2026-11-10T04:00:00Z", created_by: { type: "user", id: "fixture" },
      extensions: {}, body_path: "content.md", ...fields,
    });
    await writeFile(join(root, path, "content.md"), body);
    selected[id] = revision;
  }
  if (fixture === "valid-minimal") {
    const references = reverse({ entity_id: source.entityId, revision_id: source.revisionId });
    await writeFile(join(root, "entities/ent_overview/revisions/rev_overview_a/content.md"),
      "# 항해 🌊\n<a id=\"passage_intro\"></a>\n등대 지기 ‘은빛’ — ent_port 방문.\n");
    await add("captain", "선장", "은빛이라는 별명", { aliases: ["은빛"] });
    await add("port", "항구", "항해 기록");
    await add("ruling", "결정", "지기는 한 명", { references, status: "approved" }, "decision");
    await add("option", "미결", "교대 근무 검토", { references }, "decision");
    await add("watch", "등대 감시소", "야간 당직");
    await add("tower", "등대 지도", "섬 주변");
    await Promise.all(Array.from({ length: 12 }, (_, i) => add("archive_" + String(i), "항해 일지", "등대 근처를 지났다.")));
    if (crowded) {
      const original = project.entities.get(source.entityId)?.revisions.get(source.revisionId);
      if (!original) throw Error("Missing source revision");
      await yaml(root, original.path, { ...original.meta,
        references: reverse({ entity_id: "ent_chart", revision_id: "rev_chart_a" }) });
      await add("chart", "야간 운항 도면", "진입 경로");
      await add("beacon", "유도 시설", "불빛의 주기", { aliases: ["봉화대".normalize("NFD")] });
      await add("keeper", "당직 규칙", "등대 주변의 봉화대와 항로표를 관리한다.", { references });
      await add("route", "해도", "## 항로표\n진입 경로 목록");
      await add("sailing", "연안 자료", "조류와 표식", { aliases: ["북부 항로표"] });
      await add("table", "항로표 목록", "해도 부록");
      await add("mobile", "항로표", "등대", { aliases: ["봉화대"], scope: { platform: ["mobile"] }, references });
      await Promise.all(Array.from({ length: 12 }, async (_, i) => {
        await add("back_" + String(i), "매점 당번", "간식 수령 확인", { references });
        await add("aside_" + String(i), "비고", "항로표, 항로표, 항로표");
      }));
    }
  }
  if (fixture === "game-design") {
    const references = reverse({ entity_id: rule.entityId, revision_id: rule.revisionId });
    await writeFile(join(root, "entities/ent_dodge/revisions/rev_dodge_b/content.md"),
      "# 조작\n회피 계산 순서\n1. capacity에서 비용 차감 [[ref:ref_stamina]]\n2. Δ 적용\n이전안 [[ref:ref_history]]\n");
    await add("modifier", "보정량", "Δ = 3", { aliases: ["Δ"] });
    await add("guide", "안내", "이동 예시", { references });
    await add("example", "회피 예시", "기본 비용 15");
    await add("phone", "회피", "Δ", { scope: { platform: ["mobile"] }, references });
    await add("arena", "회피", "Δ", { scope: { mode: ["pvp"] }, references });
  }
  if (fixture === "narrative") {
    await add("future", "미래 통로", "숨긴 통로", { extensions: { narrative: { record_role: "canon", world_tick: 30 } } }, "world.fact");
  }
  await yaml(root, baseline.path, { ...baseline.value, selected });
  if (fixture === "valid-minimal") await approveDecision(root);
  await commitFixture(root);
}

async function approveDecision(root: string) {
  const snapshot = await loadProject(root);
  await yaml(root, "reviews/review_ruling.yaml", {
    id: "review_ruling", subject: { entity_id: "ent_ruling", revision_id: "rev_ruling_a" },
    semantic_model_version: 1, subject_semantic_digest: semanticDigest(snapshot, "ent_ruling", "rev_ruling_a"),
    dependency_manifest_digest: dependencyManifestDigest(snapshot, "ent_ruling", "rev_ruling_a"),
    scope: {}, outcome: "accepted", reviewer: { id: "fixture", type: "user" }, created_at: "2026-11-19T00:00:00Z",
  });
}

async function measure(knowledge: RunKnowledge, args: Record<string, unknown>) {
  const start = performance.now();
  const value = await knowledge.call("knowledge.search", args);
  const result = serializeToolResult(value);
  return { request: Buffer.byteLength(JSON.stringify(args)), response: Buffer.byteLength(result), ms: Math.round(performance.now() - start) };
}

async function compare(knowledge: RunKnowledge, item: typeof cases[number]) {
  const query = { text: item.text, ...(item.fixture === "game-design" ? { scope } : {}) };
  const args = { ...query, evidence: item.evidence };
  await measure(knowledge, query);
  await measure(knowledge, args);
  const sample = async () => {
    const search = await measure(knowledge, query);
    const select = await measure(knowledge, args);
    expect(knowledge.receipts.at(-1)?.snapshotToken).toBe(knowledge.receipts.at(-2)?.snapshotToken);
    return { search, select };
  };
  const samples = [await sample(), await sample(), await sample()];
  console.log(JSON.stringify({ fixture: item.fixture, samples, related: knowledge.receipts.at(-1)?.selection?.related.map(row => row.target.entityId) }));
  const receipt = knowledge.receipts.at(-1);
  expect(receipt?.sections).toBeUndefined();
  expect(receipt?.draftRange).toBeUndefined();
  expect(receipt?.targets).toEqual([]);
  const result = receipt?.selection;
  if (!result) throw new Error("Missing evidence receipt");
  const required = result.required.map(row => row.target.entityId);
  const related = result.related.map(row => row.target.entityId);
  expect(new Set(required)).toEqual(new Set(item.required));
  expect(result.omitted.required).toBe(0);
  expect(result.omitted.missing).toEqual([]);
  expect(related.length).toBeLessThanOrEqual(10);
  expect(item.related.filter(id => related.includes(id)).length / item.related.length).toBeGreaterThanOrEqual(0.9);
  expect(JSON.stringify(result)).not.toMatch(/ent_future|ent_phone|ent_arena|rev_dodge_a|rev_stamina_b/);
  const project = await knowledge.tasks.project(knowledge.execution.runId);
  for (const row of [...result.required, ...result.related]) {
    const record = project.entities.get(row.target.entityId)?.revisions.get(row.target.revisionId);
    if (!record) throw new Error("Unpinned result");
    expect(row.bodyDigest).toBe(hash(record.body));
    expect(row.digest).toBe(hash(Array.from(record.body).slice(row.start, row.end).join("")));
    expect(row.reasons.length).toBeGreaterThan(0);
  }
  const offset = knowledge.receipts.length;
  await Promise.all(result.required.map(({ target, start, end }) =>
    knowledge.call("context.read", { target, range: { start, end }, expectedSnapshot: project.fingerprint })));
  for (const [i, { target, digest }] of result.required.entries()) {
    const read = knowledge.receipts[offset + i]?.sections;
    expect(hash(read?.map(row => {
      const text = project.entities.get(target.entityId)?.revisions.get(target.revisionId)?.body ?? "";
      return Array.from(text).slice(row.start, row.end).join("");
    }).join("") ?? "")).toBe(digest);
  }
  return result;
}

it.each(cases)("selects and reads scoped evidence for $fixture", async item => {
  const f = await indexFixture(item.fixture);
  try {
    await prepare(f.root, item.fixture);
    const registration = await registerLocal(f.app, f.root);
    const run = await new TaskService(f.app).start(registration.id, { goal: "Find evidence" });
    const now = new Date().toISOString();
    const knowledge = new RunKnowledge(f.app, {
      version: 1, id: newId("agent"), provider: "fake", runId: run.runId, registrationId: registration.id,
      installationVersion: null, requestDigest: "", state: "running", prompt: "", message: "", events: [],
      lastSequence: 0, pending: null, source: null, baselineId: "baseline_main", createdAt: now, updatedAt: now,
    });
    try {
      await knowledge.initialize();
      const result = await compare(knowledge, item);
      await expect(knowledge.call("knowledge.search", { text: item.text, evidence: item.evidence, limit: 2 }))
        .rejects.toThrow("REQUEST_INVALID");
      if (item.fixture === "narrative") {
        expect(result.worldTick).toBe(20);
        const author = await knowledge.call("knowledge.search", { text: "통로", evidence: {
          kind: "scene", story: { sequenceId: "seq_main", sceneId: "ent_scene", boundary: "after", mode: "working" } } });
        expect(JSON.stringify(author)).toContain("ent_passage");
        expect(JSON.stringify(author)).not.toContain("ent_future");
        const before = await knowledge.call("knowledge.search", { text: "통로", evidence: {
          kind: "scene", story: { ...story, boundary: "before" } } });
        expect(before).toMatchObject({ data: { worldTick: 10 } });
        expect(JSON.stringify(before)).not.toMatch(/ent_knowledge|ent_movement|ent_future/);
      } else if (item.fixture === "valid-minimal") {
        expect(result.omitted.related).toBe(4);
        expect(result.required.find(row => row.target.entityId === "ent_captain")?.reasons).toContain("alias");
        expect(result.required.find(row => row.target.entityId === "ent_ruling")?.certainty).toBe("confirmed");
        expect(result.required.find(row => row.target.entityId === "ent_option")?.certainty).toBe("provisional");
        expect(result.required.find(row => row.target.entityId === "ent_overview")?.anchor).toBe("passage_intro");
      } else {
        expect(result.required.find(row => row.target.entityId === "ent_stamina")?.reasons).toContain("parameter");
        expect(result.required.find(row => row.target.entityId === "ent_dodge")?.digest)
          .toBe(hash("회피 계산 순서\n1. capacity에서 비용 차감 [[ref:ref_stamina]]\n2. Δ 적용\n"));
        await expect(knowledge.call("knowledge.search", { text: "회피", scope, evidence: {
          kind: "game", target: { ...rule, revisionId: "rev_dodge_a" } } })).rejects.toThrow("ENTITY_NOT_SELECTED");
      }
    } finally { await knowledge.close(); }
  } finally { await removeIndexFixture(f); }
}, 120_000);

it("ranks aliases, direct and reverse links, and headings amid incidental matches", async () => {
  const f = await indexFixture();
  try {
    await prepare(f.root, "valid-minimal", true);
    const registration = await registerLocal(f.app, f.root);
    const index = await ProjectIndex.registered(f.app, registration.id);
    const options = { scopeToken: index.scopeToken, scope };
    const sample = async (text: string) => {
      const args = { text, kind: "sourcebook", target: source };
      const start = performance.now();
      const selection = await index.query<EvidenceSelection>("context-select", args, options);
      const bytes = Buffer.byteLength(JSON.stringify(selection));
      const selected = performance.now();
      const search = await index.query<{ hits: { entityId: string }[] }>("search", { text, limit: 10 }, options);
      const searchBytes = Buffer.byteLength(JSON.stringify(search));
      const end = performance.now();
      expect(search.snapshotToken).toBe(selection.snapshotToken);
      const { related, required, omitted } = selection.data;
      expect(new Set(required.map(row => row.target.entityId))).toEqual(
        new Set(["ent_overview", "ent_captain", "ent_port", "ent_ruling", "ent_option"]));
      expect(omitted.missing).toEqual([]);
      const ranked = related.map(row => row.target.entityId);
      const hits = search.data.hits.map(row => row.entityId);
      expect([...ranked, ...hits]).not.toContain("ent_mobile");
      expect(omitted.required).toBe(0);
      expect(related.find(row => row.target.entityId === "ent_chart")?.reasons).toContain("reference");
      expect(related.find(row => row.target.entityId === "ent_keeper")?.reasons).toEqual(["reverse", "text"]);
      if (text === "항로표") {
        expect(related.find(row => row.target.entityId === "ent_route")).toMatchObject({
          reasons: ["heading"], digest: hash("## 항로표\n"),
        });
        expect(related.find(row => row.target.entityId === "ent_sailing")?.reasons).toContain("alias");
      }
      return { ranked, hits, bytes, searchBytes, ms: Math.round(selected - start), searchMs: Math.round(end - selected) };
    };
    async function compareQuery(text: string) {
      await sample(text);
      const samples = [await sample(text), await sample(text), await sample(text)];
      console.log(JSON.stringify({ text, samples }));
      return samples;
    }
    try {
      const beacon = await compareQuery("봉화대");
      const chart = await compareQuery("항로표");
      for (const { ranked, hits } of beacon) {
        expect(ranked.slice(0, 3)).toEqual(["ent_beacon", "ent_chart", "ent_keeper"]);
        expect(hits).toEqual(["ent_beacon", "ent_keeper"]);
      }
      for (const { ranked, hits } of chart) {
        expect(ranked.slice(0, 5)).toEqual(["ent_sailing", "ent_table", "ent_chart", "ent_route", "ent_keeper"]);
        expect(hits.slice(0, 3).sort((a, b) => a.localeCompare(b))).toEqual(["ent_route", "ent_sailing", "ent_table"]);
      }
      const first = await index.query<{ hits: { entityId: string }[] }>("search", { text: "항로표", limit: 1 }, options);
      expect(first.data.hits.map(hit => hit.entityId)).toEqual(chart[0]?.hits.slice(0, 1));
      const exact = await index.query<{ hits: { entityId: string }[] }>("search", { text: "항로표", mode: "exact" }, options);
      expect(exact.data.hits).toEqual([]);
    } finally { await index.close(); }
    // A changed decision still needs to be read, but its prior review is stale.
    await writeFile(join(f.root, "entities/ent_ruling/revisions/rev_ruling_a/content.md"), "## 항로표\n추가 합의 필요");
    const changed = await loadProject(f.root);
    const selection = selectEvidence(changed, analysisOf(changed, "baseline_main"), scope,
      { kind: "sourcebook", target: source, text: "항로표" });
    expect(selection.required.find(row => row.target.entityId === "ent_ruling")?.certainty).toBe("provisional");
  } finally { await removeIndexFixture(f); }
}, 120_000);

it.each(["reader", "character"] as const)("uses only %s disclosures at the bound scene boundary", async kind => {
  const snapshot = await loadProject("fixtures/narrative");
  const analysis = analysisOf(snapshot, "baseline_main");
  const query = (boundary: "before" | "after", text: string) => perspectiveQuery(snapshot, "baseline_main", {}, analysis,
    { kind, story: { ...story, boundary } }, "context-select", { kind: "scene", text });
  const text = kind === "character" ? "통로 인지" : "왕궁";
  expect(query("before", text)).toMatchObject({ required: [], related: [] });
  const publicBody = kind === "character" ? "# 통로 인지" : "왕궁에 비밀 통로가 있다.";
  const result = query("after", text);
  expect(result).toMatchObject({ required: [{ bodyDigest: hash(publicBody), digest: hash(publicBody) }] });
  expect(JSON.stringify(result)).not.toMatch(/ent_passage|rev_passage|ent_reveal|ent_knowledge|passage_discovery/);
  expect(query("after", kind === "character" ? "왕궁" : "통로 인지")).toMatchObject({ required: [], related: [] });
});

it("reports an unavailable dependency instead of substituting the selected version", async () => {
  const project = await loadProject("fixtures/game-design");
  const base = project.baselines.get("baseline_main");
  if (!base) throw new Error("Missing fixture baseline");
  const value = { ...base.value, selected: { ...base.value.selected, ent_stamina: "rev_stamina_b" } };
  const snapshot = { ...project, baselines: new Map([["baseline_main", { ...base, value }]]) };
  const result = selectEvidence(snapshot, analysisOf(snapshot, "baseline_main"), scope, { kind: "game", target: rule, text: "회피" });
  expect(result.omitted.missing).toEqual([{ reason: "unavailable", target: { entity_id: "ent_stamina", revision_id: "rev_stamina_a" } }]);
  expect(result.required.map(item => item.target.revisionId)).not.toContain("rev_stamina_b");
});

it("pins a complete normalized match across long line boundaries and reports the required cutoff", () => {
  const body = "🌊\r\n" + "x".repeat(1535) + "항구".normalize("NFD") + "로 이동\r\n";
  const documents = Array.from({ length: 80 }, (_, i) => ({
    entityId: "ent_view_" + String(i), revisionId: "rev_view_" + String(i), body,
  }));
  const args = { kind: "scene", text: "항구" };
  const found = selectDisclosures(documents, args, 1);
  expect(found.required).toHaveLength(32);
  expect(found.omitted.required).toBe(48);
  expect(selectDisclosures(documents.toReversed(), args, 1)).toEqual(found);
  for (const row of found.required) {
    const part = Array.from(body).slice(row.start, row.end).join("");
    expect(part.normalize("NFC")).toContain("항구");
    expect(row.digest).toBe(hash(part));
    expect(row.bodyDigest).toBe(hash(body));
  }
});
