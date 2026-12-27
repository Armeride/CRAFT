import type { ProjectSnapshot } from "../../domain/src/model.js";
import { fileFailure, hash } from "../../project-fs/src/files.js";
import type { ManualRevision } from "./manual-contracts.js";

import type { BoundSelection, DraftRead, Edit, EditRequest, EditSelection, Range, Target } from "./section-contracts.js";

const fail = (code: string) => fileFailure(code, "Cannot apply the requested draft edits", "project.yaml");

function validRange({ start, end }: Range, length: number) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < end && end <= length;
}

function inputs(snapshot: ProjectSnapshot, taskId: string, target: Target) {
  const root = "tasks/" + taskId + "/working/";
  const context = snapshot.files.get(root + "ui-context.json");
  const draft = snapshot.files.get(root + "ui-draft.md");
  const revision = snapshot.entities.get(target.entityId)?.revisions.get(target.revisionId);
  if (!revision?.writable || !context) throw fail("WORKING_CONTEXT_INVALID");
  const metaDigest = snapshot.files.get(revision.path)?.digest;
  const sourceDigest = snapshot.files.get(revision.bodyPath)?.digest;
  if (!sourceDigest || !metaDigest) throw fail("REVISION_NOT_FOUND");
  if (draft?.text === undefined) throw fail("DRAFT_NOT_FOUND");
  return { meta: revision.meta, contextDigest: context.digest, metaDigest, sourceDigest,
    draftDigest: draft.digest, text: draft.text };
}

// The host supplies the selection at execution start. A later tool call cannot grant itself a range.
export function bindSelection(snapshot: ProjectSnapshot, taskId: string, baselineId: string,
  source: Target | null, selection: EditSelection): BoundSelection {
  if (!source || source.entityId !== selection.entityId || source.revisionId !== selection.revisionId)
    throw fail("EDIT_SCOPE_FORBIDDEN");
  const { contextDigest, metaDigest, sourceDigest, draftDigest, text } = inputs(snapshot, taskId, source);
  if (selection.draftDigest !== draftDigest) throw fail("BASE_CHANGED");
  if (!validRange(selection, Array.from(text).length)) throw fail("REQUEST_INVALID");
  return { taskId, baselineId, ...source, contextDigest, metaDigest, sourceDigest, draftDigest,
    start: selection.start, end: selection.end };
}

function anchors(text: string) {
  return Array.from(text.matchAll(/<a\s+id="[a-z][a-z0-9_-]*"\s*>\s*<\/a>/g),
    match => ({ start: match.index, end: match.index + match[0].length }));
}

function verifyEdit(edit: Edit, selection: BoundSelection, snapshot: string, reads: readonly DraftRead[]) {
  if (!validRange(edit, selection.end) || edit.start < selection.start) throw fail("EDIT_SCOPE_FORBIDDEN");
  if (!reads.some(read => read.workingFingerprint === snapshot && read.bodyDigest === selection.draftDigest &&
      read.start === edit.start && read.end === edit.end && read.digest === edit.digest))
    throw fail("EDIT_READ_REQUIRED");
  if (Buffer.from(edit.replacement).toString("utf8") !== edit.replacement) throw fail("INVALID_UTF8");
}

function splice(text: string, edits: readonly Edit[]) {
  const points = Array.from(text);
  const tags = anchors(text);
  let cursor = 0, offset = 0, result = "";
  for (const edit of edits) {
    if (edit.start < cursor) throw fail("EDIT_OVERLAP");
    const prefix = points.slice(cursor, edit.start).join("");
    const original = points.slice(edit.start, edit.end).join("");
    if (hash(original) !== edit.digest) throw fail("BASE_CHANGED");
    const start = offset + prefix.length, end = start + original.length;
    if (tags.some(tag => start < tag.end && end > tag.start)) throw fail("ANCHOR_CHANGED");
    if (splitsLineEnding(text, start) || splitsLineEnding(text, end)) throw fail("REQUEST_INVALID");
    result += prefix + edit.replacement;
    if (result.length > 300000) throw fail("SOURCE_SIZE_LIMIT");
    cursor = edit.end;
    offset = end;
  }
  result += points.slice(cursor).join("");
  if (result.length > 300000) throw fail("SOURCE_SIZE_LIMIT");
  if (result === text) throw fail("NO_CHANGES");
  // A new anchor can be assembled across a replacement boundary.
  if (anchors(result).length !== tags.length) throw fail("ANCHOR_CHANGED");
  return result;
}

function splitsLineEnding(text: string, offset: number) {
  return text[offset - 1] === "\r" && text[offset] === "\n";
}

export function planSectionEdits(snapshot: ProjectSnapshot, taskId: string, baselineId: string,
  selection: BoundSelection, request: EditRequest, reads: readonly DraftRead[]): ManualRevision {
  if (taskId !== selection.taskId || baselineId !== selection.baselineId) throw fail("EDIT_SCOPE_FORBIDDEN");
  const current = inputs(snapshot, taskId, selection);
  if (snapshot.fingerprint !== request.expectedSnapshot || request.draftDigest !== selection.draftDigest ||
      current.draftDigest !== selection.draftDigest || current.contextDigest !== selection.contextDigest ||
      current.sourceDigest !== selection.sourceDigest || current.metaDigest !== selection.metaDigest)
    throw fail("BASE_CHANGED");
  if (!request.edits.length || request.edits.length > 12) throw fail("REQUEST_INVALID");
  for (const edit of request.edits) verifyEdit(edit, selection, snapshot.fingerprint, reads);
  const body = splice(current.text, [...request.edits].sort((a, b) => a.start - b.start));
  const { meta } = current;
  // UTF-8 decoding strips a leading BOM. Keep the original bytes outside the edits.
  const bom = hash(current.text) === current.draftDigest ? "" : "\uFEFF";
  if (hash(bom + current.text) !== current.draftDigest) throw fail("INVALID_UTF8");
  return {
    entityId: selection.entityId, parentRevision: selection.revisionId, baselineId,
    title: meta.title, body: bom + body, status: "draft", select: false,
    references: meta.references, extensions: meta.extensions, scope: meta.scope, tags: meta.tags ?? [],
  };
}
