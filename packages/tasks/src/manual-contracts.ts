import type { Issue } from '../../domain/src/analysis.js';
import type { Revision, Baseline, Proposal, Task, Review, Reference, SnapshotTarget } from '../../schema/src/generated.js';
import type { Run } from '../../workspace-runtime/src/generated.js';
import type { BaselineAnalysis } from '../../domain/src/analysis.js';
export interface ManualRevision { entityId?: string; parentRevision?: string; kind?: string; title: string; status: Revision['status']; scope: Revision['scope']; references: Revision['references']; extensions: Revision['extensions']; tags: string[]; body: string; baselineId: string; select: boolean }
export type Disposition = 'include' | 'hold' | 'rework';
export type ManualCommand = { type: 'disposition'; proposalId: string; disposition: Disposition } | { type: 'revision'; value: ManualRevision } | { type: 'baseline'; value: Baseline } | { type: 'review'; entityId: string; revisionId: string; outcome: Review['outcome'] } | { type: 'select'; baselineId: string; entityId: string; revisionId: string };
export interface ManualResult { entityId?: string; revisionId?: string; proposalId?: string; baselineId?: string; reviewId?: string; imagePaths?: string[] }
export interface ManualInspection { dispositions: Record<string, Disposition | 'integrated'>; reviewSnapshot: string; proposalRows: ProposalRow[]; integrated: boolean; editor: { text: string; digest: string | null }; run: Run; snapshot: string; task: Task; baselines: Baseline[]; proposals: Proposal[]; reviews: Review[]; analysis: BaselineAnalysis }
export interface IntegrationRecord { version: 1; id: string; registrationId: string; runId: string; requestId: string; requestDigest: string; state: 'prepared' | 'applying' | 'applied' | 'cancelled'; sourceCommit: string; sourceSnapshot: string; targetRef: string; target: { root: string; commonDir: string; commit: string; indexDigest: string | null; status: string; fingerprint: string }; candidateCommit: string; candidateSnapshot: string; candidateFilesFingerprint: string; reviewId: string; diffFormat?: 'binary-summary' | 'task-record-summary'; diffDigest: string; token: string; proposalIds: string[]; diff: string; advisories?: { baselineId: string; issue: Issue }[] }
export interface CheckpointChoice { taskId: string; ref: string; commit: string; runnable: boolean; task: { title: string }; checkpoint: { summary: string } }

export interface ProposalRow {
  proposalId: string;
  change: number;
  key: string;
  title: string;
  added: boolean;
  selections: string[];
  sources: string[];
}
export interface ProposalSource {
  bodyDigest: string;
  sourceDigest: string;
  key: string;
  title: string;
  role: 'parent' | 'input' | Reference['relation'];
  reference?: Reference;
  anchor?: string;
  imported?: { path: string; commit: string; digest: string; document?: import('./import-contracts.js').ImportDocument };
}
export interface ProposalDetail {
  row: ProposalRow;
  baseCommit: string;
  selected: boolean;
  sources: ProposalSource[];
  target: SnapshotTarget;
  meta: Revision;
  body: string;
  diff: ReturnType<typeof import('../../domain/src/diff.js').revisionDiff> | null;
  diagnostics: Issue[];
  decisions: { review: Review; current: boolean }[];
  impacts: { target: string; truncated: boolean; paths: { source: string; relations: Reference['relation'][]; selected: boolean }[] }[];
}
