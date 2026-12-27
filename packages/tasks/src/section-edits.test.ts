import { resolve } from "node:path";
import { expect, it } from "vitest";
import { loadProject } from "../../project-fs/src/project.js";
import { textFile } from "../../project-fs/src/content.js";
import { hash } from "../../project-fs/src/files.js";
import { bindSelection, planSectionEdits } from "./section-edits.js";
import type { EditRequest, DraftRead } from "./section-contracts.js";

const source = { entityId: "ent_overview", revisionId: "rev_overview_a" };
const prefix = "직접 수정 🌊\r\n";
const anchor = '<a id="passage_intro"></a>';
const passage = "민서와 민서\r\n" + anchor + "\r\n도착";
const original = prefix + passage + "\r\n꼬리";
const start = Array.from(prefix).length;
const end = start + Array.from(passage).length;
const working = "tasks/task/working/";
const draftPath = working + "ui-draft.md";
const selection = { ...source, start, end, draftDigest: hash(original) };

async function fixture() {
  const base = await loadProject(resolve("fixtures/valid-minimal"));
  const files = new Map(base.files);
  const context = textFile(working + "ui-context.json", JSON.stringify({ version: 1, source }));
  files.set(context.path, context);
  files.set(draftPath, textFile(draftPath, original));
  const snapshot = { ...base, files };
  const binding = bindSelection(snapshot, "task", "baseline_main", source, selection);
  const edit = (from: number, to: number, replacement: string) => ({
    start: from, end: to, digest: hash(Array.from(original).slice(from, to).join("")), replacement,
  });
  const request = (edits: EditRequest["edits"]): EditRequest => ({
    requestId: "11111111-2222-4333-8444-555555555555", expectedSnapshot: snapshot.fingerprint,
    draftDigest: selection.draftDigest, edits,
  });
  const evidence = (value: EditRequest) => value.edits.map(({ start, end, digest }) => ({
    start, end, digest, workingFingerprint: snapshot.fingerprint, bodyDigest: selection.draftDigest,
  }));
  const plan = (value: EditRequest, reads: DraftRead[] = evidence(value)) =>
    planSectionEdits(snapshot, "task", "baseline_main", binding, value, reads);
  return { snapshot, files, context, edit, request, evidence, plan };
}

it("replaces exact Unicode ranges simultaneously while preserving intervening bytes and inherited metadata", async () => {
  const { edit, request, plan, snapshot } = await fixture();
  const result = plan(request([edit(end - 2, end, "출항 🌅"), edit(start, start + 2, "그녀")]));
  expect(result).toMatchObject({
    entityId: source.entityId, parentRevision: source.revisionId, status: "draft", select: false,
    title: snapshot.entities.get(source.entityId)?.revisions.get(source.revisionId)?.meta.title,
  });
  expect(Buffer.from(result.body)).toEqual(Buffer.from(prefix + "그녀와 민서\r\n" + anchor + "\r\n출항 🌅\r\n꼬리"));
  expect(plan(request([edit(start, start + 2, "")])).body).toBe(original.replace("민서", ""));
});

it("rejects missing authority, overlaps, shifted repeated text, split CRLF and changed anchors", async () => {
  const { edit, request, evidence, plan, snapshot } = await fixture();
  const first = edit(start, start + 2, "수정");
  const forbidden = (from: number, to: number, replacement: string) => () => plan(request([edit(from, to, replacement)]));
  expect(() => bindSelection(snapshot, "task", "baseline_main", null, selection)).toThrow("EDIT_SCOPE_FORBIDDEN");
  expect(() => bindSelection(snapshot, "task", "baseline_main", source, { ...selection, end: 999 })).toThrow("REQUEST_INVALID");
  expect(forbidden(0, 2, "변경")).toThrow("EDIT_SCOPE_FORBIDDEN");
  expect(forbidden(end - 1, end + 1, "변경")).toThrow("EDIT_SCOPE_FORBIDDEN");
  expect(forbidden(start, start, "추가")).toThrow("EDIT_SCOPE_FORBIDDEN");
  expect(forbidden(start, start + 7, "일부")).toThrow("REQUEST_INVALID");
  expect(forbidden(start + 8, start + 9, "")).toThrow("ANCHOR_CHANGED");
  expect(forbidden(start, start + 2, '<a id="new"></a>')).toThrow("ANCHOR_CHANGED");
  expect(forbidden(start, end, anchor + "위치 변경")).toThrow("ANCHOR_CHANGED");
  expect(() => plan(request([first, edit(start + 1, start + 3, "중복")]))).toThrow("EDIT_OVERLAP");
  expect(() => plan(request([edit(start + 4, start + 6, "수정")]), evidence(request([first])))).toThrow("EDIT_READ_REQUIRED");
  expect(() => plan(request([first]), [])).toThrow("EDIT_READ_REQUIRED");
  expect(() => plan(request([{ ...first, digest: hash("다른 구절") }]))).toThrow("BASE_CHANGED");
});

it("checks the pinned snapshot, draft, source and task context when planning a write", async () => {
  const { edit, request, plan, files, context } = await fixture();
  const value = request([edit(start, start + 2, "연우")]);
  expect(() => plan({ ...value, expectedSnapshot: hash("old") })).toThrow("BASE_CHANGED");
  expect(() => plan({ ...value, draftDigest: hash("old") })).toThrow("BASE_CHANGED");
  const path = "entities/ent_overview/revisions/rev_overview_a/content.md";
  const old = files.get(path);
  if (!old) throw Error("Fixture missing");
  files.set(path, textFile(path, "다른 리비전"));
  expect(() => plan(value)).toThrow("BASE_CHANGED");
  files.set(path, old);
  files.set(context.path, textFile(context.path, "{}"));
  expect(() => plan(value)).toThrow("BASE_CHANGED");
  files.set(context.path, context);
  files.set(draftPath, textFile(draftPath, "사용자 변경" + original));
  expect(() => plan(value)).toThrow("BASE_CHANGED");
});
