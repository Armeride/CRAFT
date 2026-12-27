import type { ProjectSnapshot } from '../../domain/src/model.js';
import { rawObject } from '../../project-fs/src/content.js';
import { fileFailure } from '../../project-fs/src/files.js';
import type { Proposal } from '../../schema/src/generated.js';
import type { Disposition } from './manual-contracts.js';

export function taskProposals(snapshot: ProjectSnapshot, taskId: string) {
  return [...snapshot.documents.keys()].filter(path => path.startsWith(`tasks/${taskId}/proposals/`))
    .map(path => rawObject<Proposal>(snapshot.files, path));
}

export const dispositionPath = (taskId: string, id: string) => `tasks/${taskId}/working/ui-disposition-${id}.json`;

export function readDisposition(snapshot: ProjectSnapshot, taskId: string, id: string): Disposition {
  const path = dispositionPath(taskId, id);
  if (!snapshot.files.has(path)) return 'include';
  const record = rawObject<unknown>(snapshot.files, path);
  if (record && typeof record === 'object' && 'version' in record && record.version === 1 && 'disposition' in record) {
    const value = record.disposition;
    if (value === 'include' || value === 'hold' || value === 'rework') return value;
  }
  throw fileFailure('REQUEST_INVALID', 'Invalid proposal disposition', path);
}
