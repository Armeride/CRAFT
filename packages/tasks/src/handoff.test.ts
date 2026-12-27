import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { objectFile, rawObject } from '../../project-fs/src/content.js';
import { loadProject } from '../../project-fs/src/project.js';
import type { Task } from '../../schema/src/generated.js';
import { dispositionPath } from './dispositions.js';
import { handoff, preview, sources } from './handoff.js';

const taskPath = 'tasks/task_outline/task.yaml';
const path = 'tasks/task_outline/working/handoff.json';
const pin = { entityId: 'ent_overview', revisionId: 'rev_overview_a' };
const proposalId = 'proposal_outline';

async function fixture() {
  const snapshot = await loadProject(resolve('fixtures/valid-minimal'));
  const task = rawObject<Task>(snapshot.files, taskPath);
  const files = new Map(snapshot.files);
  const { passage, excerpt } = preview(snapshot, task, { ...pin, start: 2, end: 7 });
  const row = { ...passage, checkpointId: task.latest_checkpoint, id: 'follow_one', state: 'open', text: '재확인' };
  const record = { version: 1, taskId: task.id, requests: [row] };
  files.set(path, objectFile(path, record));
  return { snapshot, working: { ...snapshot, files }, task: { ...task, outputs: [...task.outputs, path] }, excerpt, record, row };
}

it('limits previews to available working sources and distinguishes changed, missing and legacy evidence', async () => {
  const { snapshot, working, task, excerpt } = await fixture();
  expect(excerpt).toBe('기획 개요');
  expect(sources(working, task)).toContainEqual(expect.objectContaining(pin));
  expect(() => preview(working, task, { ...pin, start: 0, end: 5000 })).toThrow('REQUEST_INVALID');
  expect(() => preview(working, task, { ...pin, revisionId: 'rev_absent', start: 0, end: 1 })).toThrow('REVISION_NOT_FOUND');
  const target = () => Promise.resolve(snapshot);
  expect((await handoff(snapshot, task, target, new Set())).digest).toBeNull();
  expect((await handoff(working, task, target, new Set([pin.entityId]))).requests[0]?.evidence).toBe('changed');
  const absent = await handoff({ ...working, baselines: new Map() }, task, target, new Set());
  expect(absent.requests[0]).toMatchObject({ state: 'open', evidence: 'missing' });
});

it('keeps holds and incomplete writes visible and gives integrated status precedence', async () => {
  const { working, snapshot, task } = await fixture();
  const disposition = dispositionPath(task.id, proposalId);
  working.files.set(disposition, objectFile(disposition, { version: 1, disposition: 'hold' }));
  const request = 'tasks/task_outline/working/agent-request-agent_example.json';
  working.files.set(request, objectFile(request, { prompt: 'old input', providerSession: 'private' }));
  task.outputs.push(request);
  const saved = await handoff(working, task, () => Promise.resolve(snapshot), new Set());
  expect(saved.proposals).toEqual([{ ...pin, proposalId, status: 'hold' }]);
  expect(saved.unfinished).toEqual(['agent_example']);
  expect(JSON.stringify(saved)).not.toContain('private');
  const files = new Map(snapshot.files);
  files.set(taskPath, objectFile(taskPath, { ...task, consumed_proposals: [proposalId] }));
  const integrated = await handoff(working, task, () => Promise.resolve({ ...snapshot, files }), new Set());
  expect(integrated.proposals).toEqual([{ ...pin, proposalId, status: 'integrated' }]);
});

it.each([{ checkpointId: 'cp_missing' }, { credentialRef: 'private' }, { text: 'Bearer placeholder' }])(
  'rejects invalid provenance and credential data %#', async extra => {
  const { working, snapshot, task, record, row } = await fixture();
  working.files.set(path, objectFile(path, { ...record, requests: [{ ...row, ...extra }] }));
  await expect(handoff(working, task, () => Promise.resolve(snapshot), new Set())).rejects.toThrow('REQUEST_INVALID');
});
