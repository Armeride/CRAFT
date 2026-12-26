import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadProject } from '../../project-fs/src/project.js';
import { rawObject } from '../../project-fs/src/content.js';
import type { Task } from '../../schema/src/generated.js';
import { decisionHistory } from '../../tasks/src/decision-history.js';
import { IntegrationService } from '../../tasks/src/integration.js';
import { ManualService } from '../../tasks/src/manual.js';
import { registerLocal } from '../../tasks/src/projects.js';
import { resumeContext } from '../../tasks/src/resume-context.js';
import { ProjectIndex } from './service.js';
import { commitFixture, indexFixture, removeIndexFixture } from './test-helpers.js';

it('recovers an accepted alternative separately from notes, integration and the selected revision', async () => {
  const f = await indexFixture();
  try {
    const registration = await registerLocal(f.app, f.root);
    const manual = new ManualService(f.app);
    const { tasks } = manual;
    const { runId, taskId } = await tasks.start(registration.id, { goal: 'Review the opening' });
    const notes = { decisions: ['Keep the ending open'], openQuestions: [], nextActions: [] };
    await tasks.saveDraft(runId, 'resume-notes.json', JSON.stringify(notes), null);
    const entityId = 'ent_overview', parentRevision = 'rev_overview_a';
    const { revisionId, proposalId } = await manual.execute(runId, (await tasks.project(runId)).fingerprint,
      randomUUID(), { type: 'revision', value: {
        entityId, parentRevision, title: 'Alternative', body: 'Another opening', baselineId: 'baseline_main',
        select: true, status: 'draft', tags: [], scope: {}, extensions: {}, references: [],
      } });
    if (!revisionId || !proposalId) throw Error('Expected a pinned proposal');
    const { reviewId } = await manual.execute(runId, (await tasks.project(runId)).fingerprint,
      randomUUID(), { type: 'review', entityId, revisionId, outcome: 'accepted' });
    const expected = { taskId, proposalId, reviewId, entityId, revisionId, workingRevision: revisionId,
      outcome: 'accepted', integrated: false, targetRevision: parentRevision, evidence: 'matched',
      sources: [entityId + '/' + parentRevision] };
    const before = await resumeContext(tasks, runId);
    expect(before).toMatchObject({ ...notes, decisionHistory: { rows: [expected], omitted: 0 } });

    const saved = (await tasks.run(runId)).run;
    if (!saved.headCommit) throw Error('Expected a checkpoint');
    const home = join(f.home, 'fresh');
    const fresh = await registerLocal(home, f.root);
    const restored = new ManualService(home).tasks;
    const resumed = await restored.resume(fresh.id, taskId, 'refs/heads/' + saved.branch, saved.headCommit);
    const index = await ProjectIndex.run(home, resumed.runId);
    try {
      await index.rebuild(index.scopeToken);
      expect(await resumeContext(restored, resumed.runId)).toMatchObject({ ...notes, decisionHistory: before.decisionHistory });
    } finally { await index.close(); }

    const working = await restored.project(resumed.runId);
    const task = rawObject<Task>(working.files, 'tasks/' + taskId + '/task.yaml');
    const target = await loadProject(f.root);
    const documents = new Map([...working.documents].filter(([path]) => !path.includes('/checkpoints/')));
    const getTarget = () => Promise.resolve(target);
    const unproven = await decisionHistory({ ...working, documents }, task, getTarget);
    expect(unproven.rows[0]).toMatchObject({ ...expected, evidence: 'missing' });
    const other = await decisionHistory(working, { ...task, base: { ...task.base, baseline_id: 'baseline_other' } }, getTarget);
    expect(other.rows[0]?.evidence).toBe('baseline');
    expect((await loadProject(f.root)).fingerprint).toBe(target.fingerprint);

    const integration = new IntegrationService(f.app);
    const plan = await integration.prepare(runId, randomUUID(), [proposalId]);
    await integration.apply(plan.id, plan.token);
    const applied = { ...expected, targetRevision: revisionId, integrated: true };
    expect((await resumeContext(restored, resumed.runId)).decisionHistory.rows).toMatchObject([applied]);
    const published = await loadProject(f.root);
    const reverted = await decisionHistory(working, task, () => Promise.resolve({ ...published, baselines: target.baselines }));
    expect(reverted.rows[0]).toMatchObject({ ...expected, integrated: true });
    const next = await restored.start(fresh.id, { goal: 'Continue from the integrated baseline' });
    expect(await resumeContext(restored, next.runId)).toMatchObject({ decisions: [], decisionHistory: { rows: [applied] } });

    // The selected revision stays the same. Only its historical source changes.
    await writeFile(join(f.root, 'entities', entityId, 'revisions', parentRevision, 'content.md'), 'Changed original');
    await commitFixture(f.root);
    const changed = await resumeContext(restored, next.runId);
    expect(changed.changedInputs).toEqual([]);
    expect(changed.decisionHistory.rows).toMatchObject([{ ...applied, evidence: 'source' }]);
    expect((await restored.project(next.runId)).entities.get(entityId)?.revisions.get(revisionId)?.meta.status).toBe('draft');
  } finally { await removeIndexFixture(f); }
}, 180_000);
