import { resolve } from "node:path";
import { expect, it } from "vitest";
import { SectionIndex } from "../../indexer/src/sections.js";
import { textFile } from "../../project-fs/src/content.js";
import { hash } from "../../project-fs/src/files.js";
import { loadProject } from "../../project-fs/src/project.js";
import type { ContextInputs } from "./brief.js";
import { serializeToolResult } from "./metrics.js";
import { readSections, type SectionRequest } from "./section-read.js";

const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };

async function prepare(draft?: string): Promise<ContextInputs> {
  const files = await loadProject(resolve("fixtures/valid-minimal"));
  const workingFiles = new Map(files.files);
  const path = "tasks/task/working/ui-draft.md";
  if (draft !== undefined) workingFiles.set(path, textFile(path, draft));
  return {
    execution: { id: "agent_1", runId: "run", baselineId: "baseline_main", source },
    taskId: "task", basisCommit: "commit", view: "basis", snapshotToken: "token", files,
    working: { ...files, fingerprint: hash(draft ?? "missing"), files: workingFiles },
  };
}

it("locates Korean terms in the original text and restores Markdown and YAML context after cache loss", async () => {
  const text = [
    "# 설정", "## 항로", '<a id="passage_harbor"></a>', "| 이름 | 항구 |", "| --- | --- |",
    "| 🌊민서 | 부산 민서 |", "```yaml", "인물:", "  - 이름: 민서", "    배:", "      소속: 부산", "```",
    "## 다음", "민서",
  ].join("\r\n");
  const inputs = await prepare(text);
  const query: SectionRequest = { target: "draft", terms: ["민서", "부산"], anchor: "passage_harbor" };
  const index = new SectionIndex();
  const page = readSections(inputs, index, query);
  expect(readSections(inputs, new SectionIndex(), query)).toEqual(page);
  expect(page.result.sections).toHaveLength(3);
  const [row, person, ship] = page.result.sections;
  expect(row).toMatchObject({
    headings: ["설정", "항로"], line: 6, tableHeader: "| 이름 | 항구 |", anchor: "passage_harbor",
    matches: [{ term: "민서" }, { term: "부산" }],
  });
  expect(row?.matches?.[0]?.positions).toHaveLength(2);
  expect(person?.yamlPath).toEqual(["인물", "이름"]);
  expect(ship?.yamlPath).toEqual(["인물", "배", "소속"]);
  const points = Array.from(text);
  for (const section of page.result.sections) {
    expect(points.slice(section.start, section.end).join("")).toBe(section.text);
    expect(section.digest).toBe(hash(section.text));
    for (const match of section.matches ?? []) {
      for (const offset of match.positions) expect(points.slice(offset, offset + 2).join("")).toBe(match.term);
    }
  }
  expect(JSON.stringify(page.evidence)).not.toContain("민서");
  expect(readSections(inputs, index, { target: "draft", terms: ["민서"] }).result.sections).toHaveLength(3);
});

it("finds two-character names across search windows with normalized Hangul and exact code point ranges", async () => {
  const text = "🌊".repeat(511) + "민서" + "동해".normalize("NFD");
  const inputs = await prepare(text);
  const index = new SectionIndex();
  const page = readSections(inputs, index, { target: "draft", terms: ["민서", "동해"] });
  expect(page.result.sections.flatMap(row => row.matches ?? [])).toEqual([
    { term: "민서", positions: [511] }, { term: "동해", positions: [513] },
  ]);
  const emoji = await prepare("문장👩‍🚀 끝");
  const inside = readSections(emoji, index, { target: "draft", terms: ["🚀"] });
  expect(inside.result.sections[0]?.matches).toEqual([{ term: "🚀", positions: [4] }]);
  const range = { start: 510, end: 513 };
  const exact = readSections(inputs, index, { target: "draft", range });
  expect(exact.result.sections).toMatchObject([{ ...range, text: "🌊민서" }]);
  expect(exact.evidence).toEqual([{ ...range, target: "draft", bodyDigest: hash(text), digest: hash("🌊민서") }]);
});

it("restricts baseline discovery to selected revisions and separates missing and empty drafts", async () => {
  const inputs = await prepare();
  const index = new SectionIndex();
  const read = (request: SectionRequest) => readSections(inputs, index, request);
  const selected = read({ target: "baseline", terms: ["소설", "게임"] });
  expect(selected.result.sections).toMatchObject([{ target: source, anchor: "passage_intro" }]);
  expect(read({ target: source })).toEqual(read({ target: "source" }));
  expect(read({ target: "baseline", terms: ["미공개"] }).evidence).toEqual([]);
  expect(() => read({ target: "draft" })).toThrow("DRAFT_NOT_FOUND");
  expect(readSections(await prepare(""), index, { target: "draft" }).result.sections).toEqual([]);
  expect(() => read({ target: "baseline" })).toThrow("REQUEST_INVALID");
  expect(() => read({ target: "source", range: { start: 4, end: 3 } })).toThrow("REQUEST_INVALID");
  expect(() => read({ target: "source", range: { start: 0, end: 50000 } })).toThrow("REQUEST_INVALID");
  expect(() => read({ target: { ...source, revisionId: "rev_missing" } })).toThrow("REVISION_NOT_FOUND");
  expect(() => read({ target: "source", expectedSnapshot: "stale" })).toThrow("BASE_CHANGED");
});

it("paginates by rows and escaped bytes, preserves every character and binds cursors to the execution, query and snapshots", async () => {
  const text = "행\r\n".repeat(14) + '한🌊"\\'.repeat(6000);
  const inputs = await prepare(text);
  const index = new SectionIndex();
  const first = readSections(inputs, index, { target: "draft" });
  expect(first.result.sections).toHaveLength(12);
  expect(first.result.omitted?.reason).toBe("section_limit");
  const args = first.result.omitted?.next.arguments;
  if (!args) throw Error("Missing cursor");
  for (const changed of [
    { ...inputs, execution: { ...inputs.execution, id: "agent_2" } },
    { ...inputs, working: { ...inputs.working, fingerprint: "changed" } },
    { ...inputs, snapshotToken: "another" },
  ]) expect(() => readSections(changed, index, args)).toThrow("BASE_CHANGED");
  expect(() => readSections(inputs, index, { ...args, terms: ["행"] })).toThrow("BASE_CHANGED");
  let page = first;
  const chunks: string[] = [];
  const reasons = new Set<string>();
  for (;;) {
    expect(Buffer.byteLength(serializeToolResult(page.result))).toBeLessThanOrEqual(32768);
    expect(page.evidence).toHaveLength(page.result.sections.length);
    expect(page.evidence.length).toBeLessThanOrEqual(12);
    chunks.push(...page.result.sections.map(row => row.text));
    if (!page.result.omitted) break;
    reasons.add(page.result.omitted.reason);
    expect(chunks.length).toBeLessThan(40);
    page = readSections(inputs, new SectionIndex(), page.result.omitted.next.arguments);
  }
  expect(reasons).toEqual(new Set(["section_limit", "byte_budget"]));
  expect(chunks.join("")).toBe(text);
  expect(() => readSections({ ...inputs, taskId: "한".repeat(12000) }, index, { target: source })).toThrow("CONTEXT_LIMIT");
});

it("issues a draft range digest only when the whole unfiltered range fits on one page", async () => {
  const text = "한 줄\r\n".repeat(14);
  const inputs = await prepare(text);
  const index = new SectionIndex();
  const range = { start: 0, end: text.length };
  const read = (args: SectionRequest) => readSections(inputs, index, args);
  const first = read({ target: "draft", range });
  expect(first.result).not.toHaveProperty("rangeDigest");
  expect(first.draftRange).toBeUndefined();
  const next = first.result.omitted?.next.arguments;
  if (!next) throw Error("Expected a cursor");
  expect(read(next).draftRange).toBeUndefined();
  const short = { start: 0, end: 10 };
  expect(read({ target: "draft", range: short, terms: ["한"] }).draftRange).toBeUndefined();
  expect(read({ target: "source", range: short }).draftRange).toBeUndefined();
  const complete = read({ target: "draft", range: short });
  expect(complete.result.rangeDigest).toBe(hash(text.slice(0, 10)));
  expect(complete.draftRange).toEqual({ ...short, digest: complete.result.rangeDigest,
    bodyDigest: hash(text), workingFingerprint: inputs.working.fingerprint });
});
