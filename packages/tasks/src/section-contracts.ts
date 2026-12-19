export interface Range { start: number; end: number }
export interface Target { entityId: string; revisionId: string }

export interface EditSelection extends Range, Target { draftDigest: string }
export interface BoundSelection extends EditSelection {
  taskId: string;
  baselineId: string;
  contextDigest: string;
  metaDigest: string;
  sourceDigest: string;
}

export interface DraftRead extends Range {
  digest: string;
  bodyDigest: string;
  workingFingerprint: string;
}

export interface Edit extends Range { digest: string; replacement: string }
export interface EditRequest {
  requestId: string;
  expectedSnapshot: string;
  draftDigest: string;
  edits: Edit[];
}
