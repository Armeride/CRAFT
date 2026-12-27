import { randomUUID } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { repositoryGuard } from '../packages/git-workspace/src/worktree.js';
import { commitFixture, indexFixture, removeIndexFixture, type IndexFixture } from '../packages/indexer/src/test-helpers.js';
import { rawObject } from '../packages/project-fs/src/content.js';
import { loadCommittedProject } from '../packages/project-fs/src/git-baseline.js';
import type { Task } from '../packages/schema/src/generated.js';
import { changeFollowUp, preview } from '../packages/tasks/src/handoff.js';
import { ManualService } from '../packages/tasks/src/manual.js';
import { registerLocal } from '../packages/tasks/src/projects.js';
import { resumeContext } from '../packages/tasks/src/resume-context.js';
import { compare, restrictedReader, score, type Scenario } from './independent-review.js';
import { prepareChapters } from './review-chapters.js';

interface Trial {
  scenario: Scenario;
  fixture: string;
  entityId: string;
  revisionId: string;
  question: string;
  claim: string;
  errors: string[];
}

// Golden labels are held by the scorer, not supplied to either reviewer.
const cases: Trial[] = [
  { scenario: 'scene', fixture: 'narrative', entityId: 'ent_third', revisionId: 'rev_third',
    question: '3장 직후 인물의 인식과 시각을 확인한다.',
    claim: 'attitude=knows\nperception=열쇠를 잃어버렸다.\ntick=50', errors: ['attitude', 'tick'] },
  { scenario: 'sourcebook', fixture: 'valid-minimal', entityId: 'ent_overview', revisionId: 'rev_overview_a',
    question: '관계의 처리 상태와 연결 대상을 확인한다.',
    claim: 'disposition=include\nrelation=related_to\nlinked=ent_map', errors: ['disposition', 'linked'] },
  { scenario: 'game', fixture: 'game-design', entityId: 'ent_dodge', revisionId: 'rev_dodge_b',
    question: '회피의 적용 모드와 차감 결과를 확인한다.',
    claim: 'mode=pvp\nunit=points\nremaining=-85', errors: ['mode', 'remaining'] },
];
const forbidden = /OUTSIDE_RANGE|PRIVATE_RELATION|ent_fifth|ent_passage|붉은 장갑|자백|도난|rev_dodge_a|ref_history|rev_stamina_b/;

async function holdRelation(manual: ManualService, runId: string) {
  const snapshot = async () => (await manual.tasks.project(runId)).fingerprint;
  const result = await manual.execute(runId, await snapshot(), randomUUID(), { type: 'revision', value: {
    title: 'PRIVATE_RELATION', body: 'PRIVATE_RELATION', status: 'draft', scope: {}, tags: [], extensions: {},
    baselineId: 'baseline_main', select: false, references: [{
      reference_id: 'ref_overview', relation: 'related_to', propagation: 'none', update_policy: 'pinned',
      target: { entity_id: 'ent_overview', revision_id: 'rev_overview_a' },
    }],
  } });
  if (!result.proposalId) throw Error('Missing relationship');
  await manual.execute(runId, await snapshot(), randomUUID(), {
    type: 'disposition', proposalId: result.proposalId, disposition: 'hold',
  });
}

async function prepare(f: IndexFixture, trial: Trial) {
  if (trial.scenario === 'scene') await prepareChapters(f.root);
  const { entityId, revisionId, question, claim } = trial;
  await appendFile(join(f.root, 'entities', entityId, 'revisions', revisionId, 'content.md'),
    '\nOUTSIDE_RANGE 🌊\n' + claim + '\nOUTSIDE_RANGE\n');
  await commitFixture(f.root);
  const registration = await registerLocal(f.app, f.root);
  const manual = new ManualService(f.app);
  const tasks = manual.tasks;
  const run = await tasks.start(registration.id, { goal: question });
  if (trial.scenario === 'sourcebook') await holdRelation(manual, run.runId);
  const working = await tasks.project(run.runId);
  const task = rawObject<Task>(working.files, 'tasks/' + run.taskId + '/task.yaml');
  const body = working.entities.get(entityId)?.revisions.get(revisionId)?.body;
  if (!body?.includes(claim)) throw Error('Missing claim');
  const start = Array.from(body.slice(0, body.indexOf(claim))).length;
  const { passage } = preview(working, task, { entityId, revisionId, start, end: start + Array.from(claim).length });
  await changeFollowUp(tasks, run.runId, { action: 'add', passage, text: question,
    checkpointId: task.latest_checkpoint, expectedDigest: null });
  const summary = await resumeContext(tasks, run.runId);
  const [request] = summary.handoff.requests;
  if (!request || request.evidence !== 'current') throw Error('Missing current request');
  const before = await repositoryGuard(run.path);
  const target = await loadCommittedProject(f.root, summary.currentTarget);
  const source = { path: run.path, commit: before.commit, taskId: task.id, scenario: trial.scenario, request, target };
  return { before, source, summary, current: () => resumeContext(tasks, run.runId) };
}

type Mode = 'single' | 'parallel';
type Input = Parameters<typeof compare>[0];
async function measure(source: Input, errors: string[]) {
  const order: Mode[] = ['single', 'parallel', 'parallel', 'single', 'single', 'parallel'];
  const samples: Record<Mode, number[]> = { single: [], parallel: [] };
  const costs: Record<Mode, number> = { single: 0, parallel: 0 };
  const calls: Record<Mode, number> = { single: 0, parallel: 0 };
  await order.reduce(async (previous, mode) => {
    await previous;
    const result = await compare(source, mode);
    expect(JSON.stringify(result.wire)).not.toMatch(forbidden);
    expect(result.calls).toBe(mode === 'single' ? 3 : 4);
    expect(score(result.reports, errors)).toEqual({ missing: [], missed: [], falsePositives: [], conflicts: [], unchecked: [] });
    samples[mode].push(Math.round(result.ms * 10) / 10);
    costs[mode] = result.transfer;
    calls[mode] = result.calls;
  }, Promise.resolve());
  return { samples, costs, calls };
}

it.each(cases)('compares single and independent reads for $scenario at one checkpoint', async trial => {
  const f = await indexFixture(trial.fixture);
  try {
    const original = await prepare(f, trial);
    const { source, summary } = original;
    const root = await repositoryGuard(f.root);
    const measured = await measure(source, trial.errors);
    const controller = new AbortController();
    const partial = await compare(source, 'parallel', {
      signal: controller.signal, afterPassage: () => { controller.abort(); },
    });
    const incomplete = score(partial.reports, trial.errors);
    expect(incomplete).toMatchObject({ missing: ['cross/facts'], missed: [trial.errors[1]], unchecked: ['cross'] });
    expect(partial.calls).toBe(3);
    expect(partial.reports.map(item => item.state)).toEqual(['complete', 'interrupted']);
    expect(JSON.stringify(partial.wire)).not.toMatch(forbidden);
    const stale = await compare({ ...source, request: { ...source.request, end: source.request.end + 1 } }, 'parallel');
    expect(stale.calls).toBe(0);
    expect(stale.reports.map(row => row.state)).toEqual(['failed', 'failed']);
    expect(score(stale.reports, trial.errors).missed).toEqual(trial.errors);
    expect(JSON.stringify(stale.wire)).not.toContain(trial.question);
    expect(await original.current()).toEqual(summary);
    expect(await repositoryGuard(source.path)).toEqual(original.before);
    expect(await repositoryGuard(f.root)).toEqual(root);
    console.log(JSON.stringify({ scenario: trial.scenario, ...measured, incomplete,
      retained: partial.reports[0]?.observations.filter(row => row.expected !== row.actual).map(row => row.field) }));
  } finally {
    await removeIndexFixture(f);
  }
}, 180_000);

it('rejects every non-read operation and inaccessible resource before dispatch', () => {
  const dispatched: string[] = [];
  const call = restrictedReader('primary', id => { dispatched.push(id); return id; });
  for (const tool of ['changes.propose', 'changes.proposeBatch', 'draft.save', 'follow-ups.resolve',
    'external.call', 'integration.approve', 'entity.get', 'context.build']) {
    expect(() => call(tool, 'passage')).toThrow('Forbidden');
  }
  for (const resource of ['cross', 'draft', 'ent_fifth', 'rev_stamina_b', 'passage/../primary']) {
    expect(() => call('read', resource)).toThrow('Forbidden');
  }
  expect(dispatched).toEqual([]);
});

it('keeps disagreements and false positives visible instead of selecting a winner', () => {
  const report = score([
    { lane: 'primary', state: 'complete', evidence: ['passage', 'primary'],
      observations: [{ lane: 'primary', field: 'unit', actual: 'points', expected: 'points' }] },
    { lane: 'cross', state: 'complete', evidence: ['passage', 'cross'],
      observations: [{ lane: 'cross', field: 'unit', actual: 'points', expected: 'seconds' }] },
  ], []);
  expect(report).toMatchObject({ conflicts: ['unit'], falsePositives: ['unit'] });
});
