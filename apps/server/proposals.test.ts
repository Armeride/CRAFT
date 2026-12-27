import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { indexFixture, removeIndexFixture } from '../../packages/indexer/src/test-helpers.js';
import { registerLocal } from '../../packages/tasks/src/projects.js';
import { ManualService } from '../../packages/tasks/src/manual.js';
import type { ProposalDetail } from '../../packages/tasks/src/manual-contracts.js';
import { createWebApp } from './app.js';

const examples = [
  { name: 'narrative', entityId: 'ent_scene', revisionId: 'rev_scene_a', evidence: 'ent_passage', pin: 'rev_passage_a' },
  { name: 'game-design', entityId: 'ent_dodge', revisionId: 'rev_dodge_b', evidence: 'ent_stamina', pin: 'rev_stamina_a' },
];

it.each(examples)('keeps both $name alternatives and their pinned evidence separate from editor state', async example => {
  const fixture = await indexFixture(example.name);
  const { entityId, revisionId, evidence, pin } = example;
  const registration = await registerLocal(fixture.app, fixture.root);
  const service = new ManualService(fixture.app);
  const app = await createWebApp({ appData: fixture.app, port: 4173, examples: [registration.id] });
  try {
    const host = '127.0.0.1:4173';
    const session = await app.inject({ url: '/api/session', headers: { host } });
    const cookie = session.cookies.at(0);
    if (!cookie) throw Error('Session missing');
    const headers = { host, cookie: cookie.name + '=' + cookie.value, 'x-craft-csrf': session.json<{ csrf: string }>().csrf };
    const { runId, taskId } = await service.tasks.start(registration.id, { goal: 'Alternatives' });
    const initial = await service.inspect(runId);
    const baselineId = initial.task.base.baseline_id;
    const target = { entity_id: evidence, revision_id: pin };
    const batch = await service.executeAgentBatch(runId, {
      expectedSnapshot: initial.snapshot, requestId: randomUUID(), items: [
        { temporaryId: 'first', title: 'Earlier proposal', body: 'First alternative 🌄', references: [
          { reference_id: 'ref_evidence', target, relation: 'evidence', propagation: 'advisory', update_policy: 'pinned' },
          { reference_id: 'ref_quote', target: { entity_id: entityId, revision_id: revisionId },
            relation: 'cites', propagation: 'none', update_policy: 'pinned' },
        ] },
        { temporaryId: 'second', title: 'Later proposal', body: 'Last preview', references: [
          { reference_id: 'ref_dep', target: { temporaryId: 'first' }, relation: 'depends_on',
            propagation: 'blocking', update_policy: 'pinned' },
        ] },
      ],
    }, { baselineId, source: { entityId, revisionId } }, 'fake', [[], []]);
    const [first, second] = batch.items;
    if (!first?.proposalId || !first.revisionId || !second?.proposalId || !second.revisionId) throw Error('Missing proposal');
    const inspection = await service.inspect(runId);
    expect(inspection.proposalRows).toHaveLength(2);
    expect(inspection.proposalRows.every(row => row.sources.includes(entityId + '/' + revisionId))).toBe(true);
    const endpoint = '/api/runs/' + runId + '/proposals/';
    const query = '?baselineId=' + baselineId + '&change=0&snapshot=';
    const url = endpoint + first.proposalId + query + inspection.reviewSnapshot;
    expect((await app.inject({ url, headers: { host } })).statusCode).toBe(401);
    expect((await app.inject({ url: url + '&perspective=reader', headers })).statusCode).toBe(400);
    expect((await app.inject({ url: endpoint + 'proposal_unknown' + query + inspection.reviewSnapshot, headers })).statusCode).toBe(400);
    const response = await app.inject({ url, headers });
    expect(response.statusCode, response.body).toBe(200);
    const detail = response.json<ProposalDetail>();
    expect(detail.body).toBe('First alternative 🌄');
    expect(detail.selected).toBe(false);
    expect(detail.diff?.fields.map(field => field.pointer)).toContain('/title');
    expect(detail.diff?.body.after).toBe(detail.body);
    expect(detail.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: evidence + '/' + pin, role: 'evidence' }),
      expect.objectContaining({ key: entityId + '/' + revisionId, role: 'cites' }),
    ]));
    expect(detail.impacts.at(0)?.paths).toContainEqual({ source: entityId + '/' + second.revisionId, selected: false, relations: ['depends_on'] });
    expect(detail.diagnostics.map(issue => issue.code)).toContain('APPROVAL_STATUS_REQUIRED');
    const other = await service.proposal(runId, second.proposalId, { baselineId, change: 0, snapshot: inspection.reviewSnapshot });
    expect(other.diagnostics.map(issue => issue.code)).toContain('BASELINE_DEPENDENCY_MISMATCH');
    expect(other.body).toBe('Last preview');
    await service.execute(runId, inspection.snapshot, randomUUID(), {
      type: 'review', entityId, revisionId: first.revisionId, outcome: 'changes_requested',
    });
    expect((await app.inject({ url, headers })).statusCode).toBe(409);
    const current = await service.inspect(runId);
    const read = (proposalId: string) => service.proposal(runId, proposalId, { baselineId, change: 0, snapshot: current.reviewSnapshot });
    expect((await read(first.proposalId)).decisions).toMatchObject([{ current: true, review: { outcome: 'changes_requested' } }]);
    expect((await read(second.proposalId)).decisions).toEqual([]);
    expect(current.baselines).toEqual(initial.baselines);
    const draft = (await service.tasks.project(runId)).files.get('tasks/' + taskId + '/working/ui-draft.md');
    if (!draft) throw Error('Missing preview');
    expect(draft.text).toBe('Last preview');
    await service.tasks.saveDraft(runId, 'ui-draft.md', 'User edit', draft.digest);
    const edited = await service.inspect(runId);
    expect(edited.snapshot).not.toBe(current.snapshot);
    expect(edited.reviewSnapshot).toBe(current.reviewSnapshot);
    expect((await read(first.proposalId)).body).toBe(detail.body);
  } finally {
    await app.close();
    await removeIndexFixture(fixture);
  }
}, 120000);
