import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { indexFixture, removeIndexFixture } from '../../indexer/src/test-helpers.js';
import { rawObject, textFile } from '../../project-fs/src/content.js';
import type { Task } from '../../schema/src/generated.js';
import { dispositionPath } from '../../tasks/src/dispositions.js';
import { checkOutputs, outputCriteria, outputRequests } from '../../tasks/src/output-checks.js';
import { registerLocal } from '../../tasks/src/projects.js';
import { resumeContext } from '../../tasks/src/resume-context.js';
import { TaskService } from '../../tasks/src/service.js';
import { AgentService, type StartAgent } from './service.js';

const origin = 'http://127.0.0.1:4173';
const request = (): StartAgent => ({ requestId: randomUUID(), prompt: '검사', provider: 'fake' });
const points = 'remaining-points-v1';
const examples = [
  { name: 'narrative', title: '장면', sources: [{ entityId: 'ent_scene', revisionId: 'rev_scene_a' }] },
  { name: 'valid-minimal', title: '설정집', sources: [{ entityId: 'ent_overview', revisionId: 'rev_overview_a' }] },
  { name: 'game-design', title: '회피', sources: [
    { entityId: 'ent_dodge', revisionId: 'rev_dodge_b' }, { entityId: 'ent_stamina', revisionId: 'rev_stamina_a' },
  ] },
];

it.each(examples)('checks requested proposals and pinned reads across checkpoints in $name', async ({ name, title, sources }) => {
  const fixture = await indexFixture(name);
  const tasks = new TaskService(fixture.app);
  const game = name === 'game-design';
  const outputChecks = [{ title, sources, ...(game ? { rule: points } : {}) },
    ...(game ? [{ title: '오차', sources, rule: points }, { title: '단위', sources, rule: points },
      { title: '미등록', sources, rule: 'future' }, { title: '미연결', sources }] : [])];
  const references = sources.map(({ entityId, revisionId }, index) => ({
    reference_id: 'ref_src_' + String(index), relation: 'related_to', propagation: 'none',
    update_policy: 'pinned', target: { entity_id: entityId, revision_id: revisionId },
  }));
  let attempts = 0;
  const service = new AgentService(fixture.app, { adapters: { fake: {
    async execute(context) {
      attempts++;
      if (attempts > 1) return;
      const read = await context.tool('entity.getMany', { targets: sources, view: 'working' });
      if (!read || typeof read !== 'object' || !('workingFingerprint' in read)) throw new Error('Expected snapshot');
      const items = outputChecks.map((item, index) => ({
        title: item.title, temporaryId: 'item_' + String(index),
        body: game ? 'remaining_points = ' + (['85 points', '84 points', '85 seconds'][index] ?? '85 points') : title,
        references: item.title === '미연결' ? [] : references,
      }));
      await context.tool('changes.proposeBatch', { requestId: randomUUID(), expectedSnapshot: read.workingFingerprint, items });
    },
  } } });
  try {
    const registration = await registerLocal(fixture.app, fixture.root);
    await service.initialize();
    const run = await tasks.start(registration.id, { goal: title, outputChecks });
    const original = await tasks.project(run.runId);
    expect(() => outputCriteria(original, 'baseline_main', [{ title, sources }, { title: title + ' ', sources }])).toThrow();
    const before = await resumeContext(tasks, run.runId);
    expect(before.outputReport).toMatchObject({ unresolved: outputChecks.length, repair: 'none' });
    expect(before.outputReport?.rows.every(row => row.state === 'missing')).toBe(true);
    const execution = await service.start(run.runId, request(), origin);
    await service.wait(execution.id);
    const result = await service.get(execution.id);
    expect(result.state, JSON.stringify(result.diagnostic)).toBe('completed');
    const report = (await resumeContext(tasks, run.runId)).outputReport;
    expect(report?.rows[0]).toMatchObject({
      title, state: 'present', sources: sources.map(source => ({ ...source, state: 'read' })),
      calculation: game ? { state: 'match', expected: 85, actual: 85 } : { state: 'none' },
    });
    expect(attempts).toBe(1);
    if (!game) {
      expect(report).toMatchObject({ unresolved: 0, repair: 'none' });
      const working = await tasks.project(run.runId);
      const task = rawObject<Task>(working.files, 'tasks/' + run.taskId + '/task.yaml');
      const checks = outputRequests(task);
      const unread = checkOutputs(task, working, original, original, checks);
      expect(unread.rows[0]?.sources[0]?.state).toBe('unread');
      expect(unread.unresolved).toBe(1);
      const changed = checkOutputs(task, working, working, { ...original, baselines: new Map() }, checks);
      expect(changed.rows[0]?.sources[0]?.state).toBe('changed');
      const proposal = report?.rows[0]?.candidates[0];
      if (!proposal) throw new Error('Missing proposal');
      const path = dispositionPath(task.id, proposal.proposalId);
      const files = new Map(working.files);
      files.set(path, textFile(path, JSON.stringify({ version: 1, disposition: 'hold' })));
      expect(checkOutputs(task, { ...working, files }, working, original, checks).rows[0]?.state).toBe('missing');
      return;
    }
    expect(report).toMatchObject({ unresolved: 4, repair: 'available' });
    expect(report?.rows[1]?.calculation).toEqual({ state: 'mismatch', expected: 85, actual: 84 });
    expect(report?.rows.slice(2, 4).map(row => row.calculation.state)).toEqual(['unverified', 'unverified']);
    expect(report?.rows[4]?.sources[0]?.state).toBe('unlinked');
    const fork = await service.fork(execution.id);
    expect((await resumeContext(tasks, fork.runId)).outputReport).toEqual(report);
    const repair = await service.start(fork.runId, { ...request(), repairOutputs: true }, origin);
    await service.wait(repair.id);
    expect((await service.get(repair.id)).state).toBe('completed');
    const resumed = await service.fork(repair.id);
    expect((await resumeContext(tasks, resumed.runId)).outputReport).toEqual({ ...report, repair: 'used' });
    await expect(service.start(resumed.runId, { ...request(), repairOutputs: true }, origin))
      .rejects.toThrow('OUTPUT_REPAIR_UNAVAILABLE');
    expect(attempts).toBe(2);
  } finally {
    await service.close();
    await removeIndexFixture(fixture);
  }
}, 240_000);
