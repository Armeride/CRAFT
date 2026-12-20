import type { EvidenceSelection } from "../../indexer/src/evidence.js";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { ProjectIndex } from "../../indexer/src/service.js";
import type { DraftRead, EditRequest } from "../../tasks/src/section-contracts.js";
import type { ManualResult } from "../../tasks/src/manual-contracts.js";
import { ManualService } from "../../tasks/src/manual.js";
import { TaskService } from "../../tasks/src/service.js";
import { rawObject } from "../../project-fs/src/content.js";
import { semanticDigest } from "../../project-fs/src/changes.js";
import { fileFailure } from "../../project-fs/src/files.js";
import { captureFiles } from "../../project-fs/src/files.js";
import { hash } from "../../project-fs/src/files.js";
import { canonicalJson } from "../../domain/src/canonical.js";
import type { BaselineAnalysis, QueryScope } from '../../domain/src/analysis.js';
import type { ProjectSnapshot, SourceFile } from "../../domain/src/model.js";
import type { Revision, Task } from "../../schema/src/generated.js";
import type { QueryEnvelope } from "../../indexer/src/types.js";
import { isRevisionPair } from "../../indexer/src/types.js";
import { batchFailure } from "../../tasks/src/agent-batch.js";
import type { BatchRequest } from "../../tasks/src/agent-batch.js";
import type { AgentExecution } from "./contracts.js";
import { SectionIndex } from "../../indexer/src/sections.js";
import { readSections, type ReadEvidence, type SectionRequest } from "./section-read.js";
import { buildBrief, type ContextInputs } from "./brief.js";
import { loadCommittedProject } from "../../project-fs/src/git-baseline.js";
import { coveragePage, fullRead, fullRevisionReads } from "./coverage.js";
import { checkpointReviews, type ReviewReceipt } from "./review-history.js";
import { validationPage } from "./reports.js";

const identifier = { type: "string", pattern: "^[a-z][a-z0-9_-]{0,255}$" };
const view = { enum: ["basis", "working"] };
const boundedText = (length: number) => ({
  type: "string",
  minLength: 1,
  maxLength: length,
});
const schema = <T extends Record<string, unknown>>(
  properties: T,
  required: string[] = [],
) => ({ type: "object", additionalProperties: false, properties, required });

const proposalImages = {
  type: "array",
  maxItems: 8,
  description: "Attach original PNGs from the task's starting files. Provide exact relative source paths and alt text. CRAFT adds the managed links to the body and copies the bytes locally.",
  items: schema({ sourcePath: boundedText(1024), alt: boundedText(200) }, ["sourcePath", "alt"]),
};

const proposalIdentity = {
  requestId: { type: "string", format: "uuid" },
  expectedSnapshot: { type: "string", pattern: "^[a-f0-9]{64}$" },
};
const draftFields = {
  kind: {
    ...boundedText(256),
    pattern: "^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)*$",
    description: "New entity kind defaults to document. Existing entities keep their kind.",
  },
  title: boundedText(1000), body: { type: "string", maxLength: 300000 }, images: proposalImages,
  extensions: {
    type: "object",
    description: "Use project extensions. For narrative.character supply narrative: {profile: {...}, initial_state: {world_tick: integer, values: {...}}}. Omit unknown facts.",
  },
  scope: { type: "object" },
  tags: { type: "array", maxItems: 1000, items: { type: "string", maxLength: 256 } },
};
const batchSchema = schema({
  ...proposalIdentity,
  items: {
    type: "array", minItems: 1, maxItems: 32,
    items: schema({
      ...draftFields, temporaryId: identifier,
      references: {
        type: "array", maxItems: 1000,
        items: schema({
          reference_id: identifier,
          relation: { enum: ["depends_on", "evidence", "cites", "compares", "replaces", "related_to"] },
          propagation: { enum: ["blocking", "advisory", "none"] },
          update_policy: { enum: ["pinned", "track_approved", "track_all"] },
          rationale: { type: "string" },
          target: { oneOf: [
            schema({ temporaryId: identifier }, ["temporaryId"]),
            schema({ entity_id: identifier, revision_id: identifier, anchor_id: identifier }, ["entity_id", "revision_id"]),
          ] },
        }, ["reference_id", "relation", "propagation", "update_policy", "target"]),
      },
    }, ["temporaryId", "title", "body"]),
  },
}, ["requestId", "expectedSnapshot", "items"]);

const sectionOffset = { type: "integer", minimum: 0, maximum: 999999999 };
const sectionSchema = schema({
  target: { oneOf: [
    { enum: ["source", "draft", "baseline"] },
    schema({ entityId: identifier, revisionId: identifier }, ["entityId", "revisionId"]),
  ] },
  view, expectedSnapshot: proposalIdentity.expectedSnapshot, anchor: identifier,
  terms: { type: "array", minItems: 1, maxItems: 8, uniqueItems: true,
    items: { ...boundedText(128), pattern: "^(?=.*\\S)[^\\r\\n]+$" } },
  range: schema({ start: sectionOffset, end: sectionOffset }, ["start", "end"]),
  cursor: { type: "string", pattern: "^[0-9]{1,9}\\.[0-9]{1,9}\\.[a-f0-9]{64}$" },
}, ["target"]);

const evidenceSchema = {
  oneOf: [
    schema({ kind: { enum: ["sourcebook", "game"] },
      target: schema({ entityId: identifier, revisionId: identifier }, ["entityId", "revisionId"]),
    }, ["kind", "target"]),
    schema({ kind: { const: "scene" }, story: schema({
      sequenceId: identifier, sceneId: identifier, characterId: identifier,
      boundary: { enum: ["before", "after"] }, mode: { enum: ["confirmed", "working"] },
      worldTick: { type: "integer" }, eventOrder: { type: "integer", minimum: 0 },
    }, ["sequenceId", "sceneId", "boundary"]) }, ["kind", "story"]),
  ],
};
const searchSchema = (restricted: boolean) => ({
  ...schema({
    text: boundedText(256), view, limit: { type: "integer", minimum: 1, maximum: 50 },
    evidence: restricted ? schema({ kind: { const: "scene" } }, ["kind"]) : evidenceSchema,
    ...(restricted ? {} : { scope: schema({ continuity: boundedText(256), platform: boundedText(256), mode: boundedText(256) }) }),
  }, ["text"]),
  not: { required: ["evidence", "limit"] },
});

const reportCursor = { type: "string", pattern: "^[0-9]{1,9}\\.[a-f0-9]{64}$" };

export const knowledgeTools = [
  {
    name: "context.coverage",
    description: "Review read and unread ranges of selected revisions, bound source and live draft. Includes verified checkpoint reads from this view. Follow next.arguments. Read missing ranges via context.read. This grants no edit rights.",
    inputSchema: schema({ view, cursor: reportCursor }),
  },
  {
    name: "context.read",
    description: "Read up to 12 sections (32 KiB). target is source (bound revision), draft (live), {entityId,revisionId}, or baseline (selected revisions, requires terms). Optional terms match any literal, anchor filters by ID, range is [start,end) in Unicode code points for one document. expectedSnapshot checks workingFingerprint. Follow omitted.next or restart on BASE_CHANGED.",
    inputSchema: sectionSchema,
  },
  {
    name: "entity.getMany",
    description: "Read 1–32 exact entity/revision pairs from one snapshot. Ordered data entries contain data or a code. Split the request on SOURCE_SIZE_LIMIT.",
    inputSchema: schema({ view, targets: { type: "array", minItems: 1, maxItems: 32,
      items: schema({ entityId: identifier, revisionId: identifier }, ["entityId", "revisionId"]) } }, ["targets"]),
  },
  {
    name: "changes.proposeBatch",
    description: "Atomically propose 1–32 unselected drafts, one proposal per item. Use unique temporaryId keys and target:{temporaryId} for local references. With a bound source all drafts are alternatives of that source, otherwise each creates a new entity. Last draft previews in the editor. Reuse requestId for identical retries. Errors may include a zero-based itemIndex.",
    inputSchema: batchSchema,
  },
  {
    name: "knowledge.search",
    description: "Search the bound task. For ranked evidence supply a selected sourcebook or game revision, or a scene boundary. Omit limit. Inspect omitted, then read required ranges via context.read before use.",
    inputSchema: searchSchema(false),
  },
  {
    name: "entity.get",
    description: "Read an exact entity revision within this task.",
    inputSchema: schema(
      { entityId: identifier, revisionId: identifier, view },
      ["entityId", "revisionId"],
    ),
  },
  {
    name: "references.reverse",
    description: "Find direct and indirect reverse references in this task.",
    inputSchema: schema(
      { entityId: identifier, revisionId: identifier, view },
      ["entityId", "revisionId"],
    ),
  },
  {
    name: "context.build",
    description:
      "Read task context and the workingFingerprint required for changes.propose. Author mode brief omits bodies. Only in brief mode, expectedSnapshot checks the working fingerprint and cursor continues the same view. On BASE_CHANGED restart without either. Omit mode for full context.",
    inputSchema: schema({
      view, mode: { const: "brief", type: "string" },
      cursor: { type: "string", pattern: "^[1-9][0-9]{0,8}\\.[a-f0-9]{64}$" },
      expectedSnapshot: proposalIdentity.expectedSnapshot,
    }),
  },
  ...[
    ['state.evaluate', 'Evaluate a state at an explicit world tick or with a fixed hypothetical scenario.'],
    ['state.compare', 'Compare two state evaluations in the same captured baseline.'],
    ['narrative.context', 'Read a scene boundary, story state and known/revealed facts.'],
    ['game.context', 'Read scoped planning rules, unselected revisions and build observations.'],
  ].map(([name, description]) => ({ name: name!, description: description!, inputSchema: schema({
    query: { type: 'object', maxProperties: 12 }, view,
    scope: schema({ continuity: boundedText(256), platform: boundedText(256), mode: boundedText(256) }),
  }, ['query']) })),
  {
    name: "project.validate",
    description:
      "Validate the entire baseline. Omit mode for full results. Use summary for counts, details for rows. Follow data.next.arguments. Concatenate ordered fragment.json strings for each oversized entry before parsing.",
    inputSchema: schema({ view, mode: { enum: ["summary", "details"] }, cursor: reportCursor }),
  },
  {
    name: "task.checkpoint",
    description:
      "Preserve task working files, knowledge receipts and a checkpoint in Git.",
    inputSchema: schema({ summary: boundedText(4000) }, ["summary"]),
  },
  {
    name: "changes.propose",
    description:
      "Create an immutable unselected draft revision and proposal. This updates the task working document for live preview. User review and integration happen separately. Reuse requestId for an identical retry.",
    inputSchema: schema(
      {
        ...proposalIdentity,
        ...draftFields,
        references: {
          type: "array",
          maxItems: 1000,
          items: { type: "object" },
        },
      },
      ["requestId", "expectedSnapshot", "title", "body"],
    ),
  },
].map((tool) => ({
  ...tool,
  annotations: {
    readOnlyHint: !["changes.propose", "changes.proposeBatch", "task.checkpoint"].includes(tool.name),
    destructiveHint: false,
    idempotentHint: tool.name !== "task.checkpoint",
    openWorldHint: false,
  },
}));

const editSchema = schema({
  requestId: { type: "string", pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$" },
  expectedSnapshot: proposalIdentity.expectedSnapshot, draftDigest: proposalIdentity.expectedSnapshot,
  edits: {
    type: "array", minItems: 1, maxItems: 12,
    items: schema({
      start: sectionOffset, end: sectionOffset, digest: proposalIdentity.expectedSnapshot,
      replacement: { type: "string", maxLength: 300000 },
    }, ["start", "end", "digest", "replacement"]),
  },
}, ["requestId", "expectedSnapshot", "draftDigest", "edits"]);

const selectedTools = knowledgeTools.filter(tool => tool.name !== "changes.proposeBatch")
  .map(tool => tool.name === "changes.propose" ? {
    ...tool, inputSchema: editSchema,
    description: "Propose one unselected draft with 1–12 replacements inside the user selection. Copy each [start,end) and rangeDigest (as digest) from a complete unfiltered context.read draft range. Supply the same workingFingerprint as expectedSnapshot. Reuse the UUID only for identical retries.",
  } : tool);

export const povKnowledgeTools = knowledgeTools.filter(tool => ['knowledge.search', 'entity.get', 'references.reverse', 'context.build'].includes(tool.name))
  .map(tool => {
    if (tool.name === "knowledge.search") return { ...tool,
      description: "Search disclosed text. With evidence:{kind:'scene'}, omit limit and use entity.get to read the returned public targets.",
      inputSchema: searchSchema(true) };
    if (tool.name === "context.build") return { ...tool, description: "Read disclosed context from the bound perspective.", inputSchema: schema({ view }) };
    return tool;
  });

const validator = new Ajv2020({ strict: false, validateFormats: false });
interface SearchInput {
  text: string;
  limit?: number;
  scope?: QueryScope;
  evidence?: Record<string, unknown>;
}
const validSearch = validator.compile<SearchInput>(searchSchema(false));
const validProjectedSearch = validator.compile<SearchInput>(searchSchema(true));
const validEdits = validator.compile<EditRequest>(editSchema);
const validSection = validator.compile<SectionRequest>(sectionSchema);
const validBatch = validator.compile<BatchRequest>(batchSchema);
const validProposalImages = validator.compile<{ sourcePath: string; alt: string }[]>(proposalImages);
const validators = new Map(
  knowledgeTools.map((tool) => [
    tool.name,
    validator.compile(tool.inputSchema),
  ]),
);

export interface KnowledgeReceipt {
  selection?: EvidenceSelection;
  sections?: ReadEvidence[];
  draftRange?: DraftRead;
  tool: string;
  view: "basis" | "working";
  snapshotToken: string;
  sourceFingerprint: string;
  baselineFingerprint: string;
  query: Record<string, unknown>;
  resultDigest: string;
  perspective?: NonNullable<AgentExecution['perspective']>;
  basisCommit: string;
  sourceCommit: string;
  targets: {
    entityId: string;
    revisionId: string;
    sourcePath: string;
    sourceDigest: string;
    semanticDigest: string;
  }[];
}

import type { ManagedExternal } from './external.js';

function receiptTargets(files: ProjectSnapshot, args: Record<string, unknown>): KnowledgeReceipt["targets"] {
  const { entityId, revisionId } = args;
  if (typeof entityId !== "string" || typeof revisionId !== "string") return [];
  const revision = files.entities.get(entityId)?.revisions.get(revisionId);
  if (!revision) return [];
  const body = files.files.get(revision.bodyPath);
  if (!body) throw fileFailure("SOURCE_CHANGED", "Missing evidence body", revision.bodyPath);
  return [{
    entityId: revision.meta.entity_id,
    revisionId: revision.meta.revision_id,
    sourcePath: revision.bodyPath,
    sourceDigest: body.digest,
    semanticDigest: semanticDigest(files, revision.meta.entity_id, revision.meta.revision_id),
  }];
}

function queryTargets(files: ProjectSnapshot, operation: string, args: Record<string, unknown>, data: unknown) {
  if (operation === "exact-many" && Array.isArray(data))
    return data.filter(isRevisionPair).flatMap(row => "data" in row ? receiptTargets(files, row) : []);
  return receiptTargets(files, args);
}

export class RunKnowledge {
  external?: ManagedExternal;
  readonly tasks: TaskService;
  readonly receipts: KnowledgeReceipt[] = [];
  readonly managedFiles = new Map<string, string>();
  private readonly sectionIndex = new SectionIndex();
  private indexes = new Map<string, ProjectIndex>();
  private tail: Promise<unknown> = Promise.resolve();
  private initialFiles: ReadonlyMap<string, SourceFile> | undefined;
  private initialTask: Task | undefined;
  private restored?: ReviewReceipt[];
  private resumeCommit?: string;

  constructor(
    readonly appData: string,
    readonly execution: AgentExecution,
  ) {
    this.tasks = new TaskService(appData);
  }

  async initialize(): Promise<void> {
    const { run } = await this.tasks.run(this.execution.runId);
    this.initialFiles = await captureFiles(run.path, false);
    this.initialTask = rawObject<Task>(
      this.initialFiles,
      `tasks/${run.taskId}/task.yaml`,
    );
    // Pin the last committed history once. Working files written during this execution cannot add prior reads.
    const prefix = "tasks/" + run.taskId + "/working/agent-context-";
    if (run.headCommit && this.initialTask.outputs.some(path => path.startsWith(prefix))) this.resumeCommit = run.headCommit;
  }

  async assertManaged(): Promise<void> {
    if (!this.initialFiles || !this.initialTask)
      throw fileFailure(
        "AGENT_NOT_READY",
        "Execution has not initialized",
        "project.yaml",
      );
    const { run } = await this.tasks.run(this.execution.runId);
    const current = await captureFiles(run.path, false);
    const taskPath = `tasks/${run.taskId}/task.yaml`;
    const task = rawObject<Task>(current, taskPath);
    const stable = ({ status, outputs, latest_checkpoint, ...rest }: Task) =>
      rest;
    if (canonicalJson(stable(task)) !== canonicalJson(stable(this.initialTask)))
      throw fileFailure(
        "AGENT_RESULT_INVALID",
        "Task identity or inputs changed",
        taskPath,
      );
    if (
      task.latest_checkpoint !== this.initialTask.latest_checkpoint &&
      !this.managedFiles.has(
        `tasks/${run.taskId}/checkpoints/${task.latest_checkpoint}.yaml`,
      )
    )
      throw fileFailure(
        "AGENT_RESULT_INVALID",
        "Unmanaged checkpoint selection",
        taskPath,
      );
    if (
      task.outputs.some(
        (path) =>
          !this.initialTask!.outputs.includes(path) &&
          !path.startsWith(`tasks/${run.taskId}/working/`) &&
          !this.managedFiles.has(path),
      )
    )
      throw fileFailure(
        "AGENT_RESULT_INVALID",
        "Unmanaged task output",
        taskPath,
      );
    for (const path of new Set([
      ...this.initialFiles.keys(),
      ...current.keys(),
    ])) {
      if (
        this.initialFiles.get(path)?.digest === current.get(path)?.digest ||
        path === taskPath ||
        path.startsWith(`tasks/${run.taskId}/working/`)
      )
        continue;
      if (
        !current.has(path) ||
        this.managedFiles.get(path) !== current.get(path)?.digest
      )
        throw fileFailure(
          "AGENT_RESULT_INVALID",
          "Change is outside managed draft commands",
          path,
        );
    }
  }

  call(name: string, input: Record<string, unknown>): Promise<unknown> {
    const next = this.tail.catch(() => {}).then(() => this.invoke(name, input));
    this.tail = next;
    return next;
  }

  listTools() {
    if (this.execution.perspective) return povKnowledgeTools;
    return this.execution.selection ? selectedTools : knowledgeTools;
  }

  async projectedContext() {
    const result = await this.query('story', {}, 'basis');
    return { context: result.data, snapshotToken: result.snapshotToken };
  }

  private async query(
    operation: Parameters<ProjectIndex["query"]>[0],
    args: Record<string, unknown>,
    selectedView: "basis" | "working",
    scope?: QueryScope,
  ): Promise<QueryEnvelope<unknown> & { workingFingerprint?: string }> {
    return (await this.readWithEvidence(operation, args, selectedView, scope)).response;
  }

  private async boundIndex(selectedView: "basis" | "working") {
    let index = this.indexes.get(selectedView);
    if (!index) {
      index = await ProjectIndex.run(this.appData, this.execution.runId, selectedView);
      this.indexes.set(selectedView, index);
    }
    return index;
  }

  private async reviews(path: string, taskId: string) {
    if (this.resumeCommit && !this.restored) {
      const snapshot = await loadCommittedProject(path, this.resumeCommit);
      this.restored = checkpointReviews(snapshot, taskId, this.execution.source);
    }
    return [...(this.restored ?? []), ...this.receipts];
  }

  private contextualResult(operation: "context-brief" | "context-read", inputs: ContextInputs, args: Record<string, unknown>) {
    if (operation === "context-brief") return { result: buildBrief(inputs, args), receipt: {} };
    if (!validSection(args)) throw fileFailure("REQUEST_INVALID", "Invalid section query", "project.yaml");
    const { result, evidence, draftRange } = readSections(inputs, this.sectionIndex, args);
    return { result, receipt: { sections: evidence, ...(draftRange ? { draftRange } : {}) } };
  }

  private async formatResult(
    operation: Parameters<ProjectIndex["query"]>[0], inputs: ContextInputs, args: Record<string, unknown>,
    { result, analysis, path, targets, includeDraft }: {
      result: QueryEnvelope<unknown>; analysis: BaselineAnalysis | undefined;
      path: string; targets: KnowledgeReceipt["targets"]; includeDraft: boolean;
    },
  ) {
    let details: Pick<KnowledgeReceipt, "sections" | "draftRange"> = {};
    if (operation === "context-brief" || operation === "context-read") {
      const page = this.contextualResult(operation, inputs, args);
      result.data = page.result;
      details = page.receipt;
    } else if (operation === "context-coverage") {
      result.data = coveragePage(inputs, await this.reviews(path, inputs.taskId), args["cursor"]);
    } else if (analysis && args["mode"]) {
      result.data = validationPage(analysis, {
        tool: "project.validate", executionId: this.execution.id, snapshotToken: result.snapshotToken,
        view: inputs.view, cursor: args["cursor"], summaryOnly: args["mode"] === "summary",
      });
    } else if (!this.execution.perspective && (includeDraft || operation === "exact" || operation === "exact-many")) {
      details.sections = fullRevisionReads(inputs.files, targets);
      const draft = includeDraft && inputs.working.files.get("tasks/" + inputs.taskId + "/working/ui-draft.md");
      if (draft && draft.text !== undefined) details.sections.push(fullRead("draft", draft.digest, draft.text));
    }
    return details;
  }

  private async readWithEvidence(
    operation: Parameters<ProjectIndex["query"]>[0],
    args: Record<string, unknown>,
    selectedView: "basis" | "working",
    scope?: QueryScope,
    includeDraft = false,
  ) {
    const index = await this.boundIndex(selectedView);
    const { envelope: result, snapshot: files, headCommit, selection, analysis } = await index.queryForReceipt(operation, args, {
      scopeToken: index.scopeToken,
      baselineId: this.execution.baselineId,
      ...(scope ? { scope } : {}),
      ...(this.execution.perspective ? { perspective: this.execution.perspective } : {}),
    });
    if (this.receipts.length >= 500)
      throw fileFailure(
        "CONTEXT_LIMIT",
        "Knowledge receipt limit reached",
        "project.yaml",
      );
    const { run } = await this.tasks.run(this.execution.runId);
    if (selectedView === "working") await this.tasks.validateRead(run, files);
    if (run.taskId !== index.scope.taskId || run.worktreeId !== index.scope.worktreeId ||
        (selectedView === "basis" && run.basisCommit !== headCommit))
      throw fileFailure(
        "SOURCE_CHANGED",
        "Context inputs changed",
        "project.yaml",
      );
    const targets = queryTargets(files, operation, args, result.data);
    const working = includeDraft || ["context-brief", "context-read", "context-coverage"].includes(operation)
      ? await this.workingSnapshot(selectedView, files) : files;
    const inputs = { execution: this.execution, taskId: run.taskId, basisCommit: run.basisCommit,
      view: selectedView, snapshotToken: result.snapshotToken, files, working };
    const details = await this.formatResult(operation, inputs, args, {
      result, analysis, path: run.path, targets, includeDraft,
    });
    const receipt: KnowledgeReceipt = {
      tool: operation,
      ...(selection ? { selection } : {}),
      ...details,
      view: selectedView,
      snapshotToken: result.snapshotToken,
      sourceFingerprint: result.sourceFingerprint,
      baselineFingerprint: result.baselineFingerprint,
      query: { ...args, ...(scope ? { scope } : {}) },
      resultDigest: hash(canonicalJson(result.data)),
      ...(this.execution.perspective ? { perspective: this.execution.perspective } : {}),
      basisCommit: run.basisCommit,
      sourceCommit: headCommit,
      targets,
    };
    const path = join(
      this.appData,
      "agents",
      this.execution.id,
      "knowledge.jsonl",
    );
    await mkdir(dirname(path), { recursive: true });
    await appendFile(path, JSON.stringify(receipt) + "\n", "utf8");
    this.receipts.push(receipt);
    const response = this.execution.perspective
      ? { ...result, scope: { ...result.scope, root: '', commonDir: '', gitDir: '' } }
      : { ...result, ...(selectedView === "working" ? { workingFingerprint: files.fingerprint } : {}) };
    return { response, working, taskId: run.taskId };
  }

  async preserveReceipts(): Promise<void> {
    const { run } = await this.tasks.run(this.execution.runId);
    const snapshot = await this.tasks.project(run.runId);
    const name = `agent-context-${this.execution.id}.json`;
    await this.tasks.saveDraft(
      run.runId,
      name,
      JSON.stringify(
        {
          version: 1,
          baselineId: this.execution.baselineId,
          taskId: run.taskId, runId: run.runId, basisCommit: run.basisCommit,
          originalBasis: this.initialTask?.base.commit, source: this.execution.source,
          receipts: this.receipts,
        },
        null,
        2,
      ),
      snapshot.files.get(`tasks/${run.taskId}/working/${name}`)?.digest ?? null,
    );
  }

  private async track(paths: string[]): Promise<void> {
    const { run } = await this.tasks.run(this.execution.runId);
    const snapshot = await this.tasks.project(run.runId);
    const taskPath = `tasks/${run.taskId}/task.yaml`;
    const task = rawObject<Task>(snapshot.files, taskPath);
    paths.push(
      taskPath,
      `tasks/${run.taskId}/checkpoints/${task.latest_checkpoint}.yaml`,
      `tasks/${run.taskId}/checkpoints/${task.latest_checkpoint}-inputs.yaml`,
    );
    for (const path of paths) {
      const digest = snapshot.files.get(path)?.digest;
      if (digest) this.managedFiles.set(path, digest);
    }
  }

  private async proposeBatch(input: Record<string, unknown>) {
    if (!validBatch(input)) {
      const match = /^\/items\/(\d+)/.exec(validBatch.errors?.[0]?.instancePath ?? "");
      if (match) throw batchFailure(Number(match[1]), "REQUEST_INVALID");
      throw fileFailure("REQUEST_INVALID", "Invalid draft batch", "project.yaml");
    }
    const unique = new Set<string>();
    let imageBytes = 0;
    const images = input.items.map((item, index) => (item.images ?? []).map(({ sourcePath, alt }) => {
      const source = this.initialFiles?.get(sourcePath);
      if (!source || !/\.png$/i.test(sourcePath)) throw batchFailure(index, "ASSET_INVALID");
      if (!unique.has(source.digest)) {
        unique.add(source.digest);
        imageBytes += Buffer.byteLength(source.contentBase64, "base64");
        if (imageBytes > 64 * 1024 * 1024) throw batchFailure(index, "SOURCE_SIZE_LIMIT");
      }
      return { source, alt };
    }));
    const { runId, baselineId, source, provider } = this.execution;
    const result = await new ManualService(this.appData).executeAgentBatch(runId, input, { baselineId, source }, provider, images);
    const { run } = await this.tasks.run(runId);
    await this.track([
      `tasks/${run.taskId}/working/ui-operation-${input.requestId}.json`,
      ...result.items.flatMap(item => {
        if (!item.entityId || !item.revisionId || !item.proposalId) throw fileFailure("AGENT_RESULT_INVALID", "Incomplete draft identity", "project.yaml");
        const root = `entities/${item.entityId}`;
        const revision = `${root}/revisions/${item.revisionId}`;
        return [`${root}/entity.yaml`, `${revision}/meta.yaml`, `${revision}/content.md`,
          `tasks/${run.taskId}/proposals/${item.proposalId}.yaml`, ...(item.imagePaths ?? [])];
      }),
    ]);
    return result;
  }

  private async workingSnapshot(view: "basis" | "working", files: ProjectSnapshot) {
    return view === "working" ? files : this.tasks.project(this.execution.runId);
  }

  private async context(input: Record<string, unknown>, selectedView: "basis" | "working") {
    if (input["mode"] === "brief") {
      if (this.execution.perspective) throw fileFailure("CONTEXT_FORBIDDEN", "Brief is unavailable", "project.yaml");
      return (await this.query("context-brief", input, selectedView)).data;
    }
    if (input["cursor"] !== undefined || input["expectedSnapshot"] !== undefined)
      throw fileFailure("REQUEST_INVALID", "Brief parameters require mode brief", "project.yaml");
    if (this.execution.perspective) return this.projectedContext();
    const source = this.execution.source;
    const { response: context, working: snapshot, taskId } = await this.readWithEvidence(
      source ? "exact" : "catalog",
      source
        ? { entityId: source.entityId, revisionId: source.revisionId }
        : {},
      selectedView, undefined, true,
    );
    return {
      context,
      workingFingerprint: snapshot.fingerprint,
      baselineId: this.execution.baselineId,
      projectExtensions: snapshot.project.extensions,
      source,
      draft:
        snapshot.files.get(`tasks/${taskId}/working/ui-draft.md`)
          ?.text ?? "",
    };
  }

  private async trackProposal(result: ManualResult, requestId: string) {
    const { entityId, revisionId, proposalId } = result;
    if (!entityId || !revisionId || !proposalId) throw fileFailure("AGENT_RESULT_INVALID", "Missing draft identity", "project.yaml");
    const { run } = await this.tasks.run(this.execution.runId);
    const root = "entities/" + entityId;
    await this.track([
      root + "/entity.yaml", root + "/revisions/" + revisionId + "/meta.yaml",
      root + "/revisions/" + revisionId + "/content.md",
      "tasks/" + run.taskId + "/proposals/" + proposalId + ".yaml",
      "tasks/" + run.taskId + "/working/ui-operation-" + requestId + ".json",
      ...(result.imagePaths ?? []),
    ]);
    return result;
  }

  private async proposeEdits(input: Record<string, unknown>) {
    const { selection, runId, provider } = this.execution;
    if (!selection || !validEdits(input)) throw fileFailure("REQUEST_INVALID", "Expected selected draft edits", "project.yaml");
    const reads = this.receipts.flatMap(receipt => receipt.draftRange ?? []);
    const result = await new ManualService(this.appData).executeSectionEdits(runId, input, selection, reads, provider);
    const proposal = await this.trackProposal(result, input.requestId);
    if (this.execution.passage && result.revisionId) this.execution.passage.revisionId = result.revisionId;
    return proposal;
  }

  private readView(input: Record<string, unknown>) {
    if (this.execution.perspective && input["view"] === "working") throw new Error("CONTEXT_FORBIDDEN");
    return this.execution.perspective || input["view"] === "basis" ? "basis" : "working";
  }

  private search(input: Record<string, unknown>) {
    const valid = this.execution.perspective ? validProjectedSearch : validSearch;
    if (!valid(input)) throw fileFailure("REQUEST_INVALID", "Invalid search", "project.yaml");
    const selectedView = this.readView(input);
    const { text, evidence, scope } = input;
    if (evidence) return this.query("context-select", { text, ...evidence }, selectedView, scope);
    return this.query("search", { text, limit: input.limit ?? 20 }, selectedView, scope);
  }

  private async invoke(
    name: string,
    input: Record<string, unknown>,
  ): Promise<unknown> {
    if (this.execution.perspective && !povKnowledgeTools.some(tool => tool.name === name)) throw new Error('CONTEXT_FORBIDDEN');
    await this.assertManaged();
    if (this.external && (name === 'external.call' || name === 'external.status')) {
      return this.external.call(name, input, () => this.track([]));
    }
    if (this.execution.selection && (name === "changes.propose" || name === "changes.proposeBatch")) {
      if (name === "changes.proposeBatch") throw fileFailure("EDIT_SCOPE_FORBIDDEN", "Only selected edits are allowed", "project.yaml");
      return this.proposeEdits(input);
    }
    if (name === "changes.proposeBatch") return this.proposeBatch(input);
    if (name === "knowledge.search") return this.search(input);
    const valid = validators.get(name);
    if (!valid || !valid(input))
      throw fileFailure(
        "REQUEST_INVALID",
        "Unsupported knowledge tool arguments",
        "project.yaml",
      );
    const selectedView = this.readView(input);
    switch (name) {
      case "entity.getMany":
        return this.query("exact-many", { targets: input["targets"] }, selectedView);
      case "entity.get":
        return this.query(
          "exact",
          { entityId: input["entityId"], revisionId: input["revisionId"] },
          selectedView,
        );
      case "references.reverse":
        return this.query(
          "reverse",
          {
            entityId: input["entityId"],
            revisionId: input["revisionId"],
            maxDepth: 8,
            maxResults: 100,
          },
          selectedView,
        );
      case 'state.evaluate':
      case 'state.compare':
      case 'narrative.context':
      case 'game.context': {
        const operations = { 'state.evaluate': 'state-evaluate', 'state.compare': 'state-compare', 'narrative.context': 'story', 'game.context': 'game' } as const;
        return this.query(operations[name], input['query'] as Record<string, unknown>, selectedView, input['scope'] as QueryScope | undefined);
      }
      case "project.validate":
        if (input["cursor"] !== undefined && input["mode"] !== "details")
          throw fileFailure("REQUEST_INVALID", "Only details accept a cursor", "project.yaml");
        return this.query("analyze", input, selectedView);
      case "context.coverage": return (await this.query("context-coverage", input, selectedView)).data;
      case "context.read": return (await this.query("context-read", input, selectedView)).data;
      case "context.build": return this.context(input, selectedView);
      case "task.checkpoint": {
        await this.preserveReceipts();
        const run = await this.tasks.checkpoint(
          this.execution.runId,
          "active",
          input["summary"] as string,
          "running",
          this.execution.provider,
        );
        await this.track([]);
        return { checkpointId: run.checkpointId, commit: run.headCommit };
      }
      case "changes.propose": {
        const images = input["images"];
        if (images !== undefined && !validProposalImages(images)) {
          throw fileFailure("REQUEST_INVALID", "Unsupported proposal image arguments", "project.yaml");
        }
        const attachments = (images ?? []).map(({ sourcePath, alt }) => {
          const source = this.initialFiles?.get(sourcePath);
          if (!source || !/\.png$/i.test(sourcePath)) {
            throw fileFailure("ASSET_INVALID", "PNG is absent from the task's starting files", sourcePath);
          }
          return { source, alt };
        });
        const snapshot = await this.tasks.project(this.execution.runId);
        const source = this.execution.source;
        const entity = source && snapshot.entities.get(source.entityId);
        const parent = source && entity?.revisions.get(source.revisionId)?.meta;
        const kind = typeof input["kind"] === "string" ? input["kind"] : undefined;
        if (kind && entity && kind !== entity.value.kind) {
          throw fileFailure("IMMUTABLE_ENTITY_KIND", "Revisions must retain the existing entity kind", entity.path);
        }
        const command = {
          type: "revision" as const,
          value: {
            ...(source
              ? { entityId: source.entityId, parentRevision: source.revisionId }
              : { kind: kind ?? "document" }),
            title: input["title"] as string,
            body: input["body"] as string,
            status: "draft" as const,
            select: false,
            baselineId: this.execution.baselineId,
            references: (input["references"] ??
              parent?.references ??
              []) as Revision["references"],
            extensions: (input["extensions"] ??
              parent?.extensions ??
              {}) as Revision["extensions"],
            scope: (input["scope"] ?? parent?.scope ?? {}) as Revision["scope"],
            tags: (input["tags"] ?? parent?.tags ?? []) as string[],
          },
        };
        const requestId = input["requestId"];
        if (typeof requestId !== "string") throw fileFailure("REQUEST_INVALID", "Missing request identity", "project.yaml");
        const result = await new ManualService(this.appData).executeAgent(
          this.execution.runId,
          input["expectedSnapshot"] as string,
          requestId,
          command,
          this.execution.provider,
          attachments,
        );
        return this.trackProposal(result, requestId);
      }
      default:
        throw fileFailure(
          "REQUEST_INVALID",
          "Unknown knowledge tool",
          "project.yaml",
        );
    }
  }

  async close(): Promise<void> {
    await this.tail.catch(() => {});
    await Promise.all([...this.indexes.values()].map((index) => index.close()));
  }
}
