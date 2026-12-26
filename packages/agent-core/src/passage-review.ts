import { loadCommittedProject } from "../../project-fs/src/git-baseline.js";
import type { TaskService } from "../../tasks/src/service.js";
import { AgentError, type AgentExecution, type PassageReview } from "./contracts.js";
import { reviewCoverage } from "./coverage.js";
import { checkpointReviews } from "../../tasks/src/review-history.js";

function extract(text: string, proposal: string, start: number, end: number) {
  const points = Array.from(text);
  const prefix = points.slice(0, start).join("");
  const suffix = points.slice(end).join("");
  if (!proposal.startsWith(prefix) || !proposal.endsWith(suffix) || proposal.length < prefix.length + suffix.length)
    throw new AgentError("EDIT_SCOPE_FORBIDDEN");
  return {
    prefix, suffix, original: points.slice(start, end).join(""),
    replacement: proposal.slice(prefix.length, proposal.length - suffix.length),
  };
}

// Never infer the proposal from a mutable editor buffer or a later run checkpoint.
export async function passageReview(tasks: TaskService, execution: AgentExecution): Promise<PassageReview> {
  const { selection, passage, runId, registrationId, source } = execution;
  if (execution.perspective || !selection || !passage?.after || execution.state !== "completed")
    throw new AgentError("CONTEXT_FORBIDDEN");
  const { run, registration } = await tasks.run(runId, false);
  if (run.registrationId !== registrationId || run.taskId !== selection.taskId ||
      source?.entityId !== selection.entityId || source.revisionId !== selection.revisionId)
    throw new AgentError("CONTEXT_FORBIDDEN");
  const files = await loadCommittedProject(registration.root, passage.before);
  const result = await loadCommittedProject(registration.root, passage.after);
  const draft = files.files.get("tasks/" + run.taskId + "/working/ui-draft.md");
  if (draft?.text === undefined || draft.digest !== selection.draftDigest) throw new AgentError("BASE_CHANGED");
  const proposal = passage.revisionId
    ? result.entities.get(selection.entityId)?.revisions.get(passage.revisionId)?.body : draft.text;
  if (proposal === undefined) throw new AgentError("REVISION_NOT_FOUND");
  const receipts = checkpointReviews(result, run.taskId, source, execution.id);
  const { rows, missing } = reviewCoverage({
    files, working: files, execution, taskId: run.taskId, basisCommit: run.basisCommit,
    view: "working", snapshotToken: passage.before,
  }, receipts);
  return {
    ...extract(draft.text, proposal, selection.start, selection.end), missing,
    coverage: rows.filter(row => row.target === "draft" || row.read.length || row.required.length),
  };
}
