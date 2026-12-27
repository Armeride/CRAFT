import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { gitText } from '../../git-workspace/src/git.js';
import { repositoryGuard } from '../../git-workspace/src/worktree.js';
import { textFile } from '../../project-fs/src/content.js';
import { captureFiles, fingerprint, hash } from '../../project-fs/src/files.js';
import { loadProject } from '../../project-fs/src/project.js';
import { importDocuments, preflightImport } from './import.js';
import { importedBody, importLocations, mapImport } from './import-map.js';
import { ManualService } from './manual.js';
import { IntegrationService } from './integration.js';
import { registerLocal } from './projects.js';
import { fixtureCommit, removeWorkspaceFixture, workspaceFixture } from './test-helpers.js';

const scene = '장면/대화.md', people = '인물 정보.md', rule = '규칙.md';
const dialogue = [
  '# 장면 <a id="dialogue"></a>',
  '<말> [[ref:test]] [민](../인물%20정보.md#min) [규칙](../규칙.md#비용-표)',
  '[장면](#dialogue) [절 누락](../규칙.md#other) [문서 누락](lost.md)',
  '[중복](../규칙.md#same) [외부](https://example.org/page) ![그림](../image.png)',
  '[경계](../../out.md) [인코딩](%az) [문서](../규칙.md)',
  '~~~md', '# 예시 <a id="fake"></a> [예시](other.md)', '~~~', '`[예시](example.md)`',
].join('\r\n');
const character = '## Min <a id="min"></a>\n이름';
const game = '# 비용 표\n## 효과 <a id="same"></a>\n## 효과 <a id="same"></a>';

it('maps source lines and transformed columns without guessing a duplicate target or scanning code', () => {
  const files = [textFile(scene, dialogue), textFile(people, character), textFile(rule, game),
    textFile('image.png', 'image')];
  const report = mapImport(new Map(files.map(file => [file.path, file])),
    [scene, people, rule, scene, 'missing.txt', 'image.png'], 'a'.repeat(40), { id: 'test', token: '1'.repeat(64) });
  expect(report.excluded.map(item => item.reason)).toEqual(['duplicate', 'missingFile', 'unsupported']);
  const [draft, person, cost] = report.documents;
  if (!draft || !person || !cost) throw Error('Missing document');
  expect(draft.markers.map(item => item.name)).toEqual(['장면', 'dialogue']);
  expect(cost.markers.filter(item => item.duplicate)).toHaveLength(4);
  expect(draft.links.map(item => item.status)).toEqual(['resolved', 'resolved', 'resolved', 'missingAnchor',
    'missingFile', 'ambiguous', 'external', 'unselected', 'outside', 'invalid', 'resolved']);
  expect(draft.links[0]?.target).toMatchObject({ path: people, revisionId: person.revisionId, line: 1, bodyLine: 3 });
  expect(draft.links[1]?.target).toMatchObject({ path: rule, entityId: cost.entityId, column: 3, bodyColumn: 3 });
  expect(draft.links[5]?.target).toBeUndefined();
  const body = importedBody(scene, dialogue);
  for (const link of draft.links) {
    expect(dialogue.split('\r\n')[link.line - 1]?.[link.column - 1]).toMatch(/[![]/);
    expect(body.split('\n')[link.bodyLine - 1]?.[link.bodyColumn - 1]).toMatch(/[![]/);
  }
});

it('checks Git and already dirty working inputs before allocating an import branch', async () => {
  const f = await workspaceFixture();
  try {
    const path = 'entry.md';
    await writeFile(join(f.root, path), '# Committed');
    const commit = await fixtureCommit(f.root);
    const { id } = await registerLocal(f.app, f.root);
    await writeFile(join(f.root, path), '# Working');
    const before = await repositoryGuard(f.root, false);
    const refs = () => gitText(f.root, ['for-each-ref', '--format=%(refname)']);
    const original = await refs();
    const plan = await preflightImport(f.app, id, [path], 'Existing', false, commit);
    expect(plan.workingChanges).toEqual([path]);
    expect(plan.documents[0]?.sourceDigest).toBe(hash('# Committed'));
    expect(await repositoryGuard(f.root, false)).toEqual(before);
    expect(await refs()).toBe(original);
    const apply = () => importDocuments(f.app, id, [path], 'Existing', false, plan.review);
    await expect(importDocuments(f.app, id, [path], 'Existing', true, plan.review)).rejects.toThrow(/BASE_CHANGED/);
    await writeFile(join(f.root, path), '# Updated');
    await expect(apply()).rejects.toThrow(/BASE_CHANGED/);
    await writeFile(join(f.root, path), '# Working');
    await writeFile(join(f.root, 'README.md'), 'Target edit');
    await expect(apply()).rejects.toThrow(/BASE_CHANGED/);
    await fixtureCommit(f.root);
    await expect(preflightImport(f.app, id, [path], 'Existing', false, commit)).rejects.toThrow(/BASE_CHANGED/);
    await expect(apply()).rejects.toThrow(/BASE_CHANGED/);
    expect(await refs()).toBe(original);
  } finally { await removeWorkspaceFixture(f); }
}, 90000);

it('keeps the reviewed Git map through selective integration and resume of a held alternative', async () => {
  const f = await workspaceFixture(true);
  try {
    await mkdir(join(f.root, '장면'));
    await writeFile(join(f.root, scene), '\ufeff' + dialogue);
    await writeFile(join(f.root, people), character);
    await writeFile(join(f.root, rule), game);
    const commit = await fixtureCommit(f.root), source = await registerLocal(f.app, f.root);
    const paths = [scene, people, rule];
    const before = fingerprint(await captureFiles(f.root, false));
    const plan = await preflightImport(f.app, source.id, paths, 'Novel', true, commit);
    const document = plan.documents[0];
    if (!document) throw Error('Missing preview');
    const operation = await importDocuments(f.app, source.id, paths, 'Novel', true, plan.review);
    const imported = await loadProject(operation.path);
    const { entityId, revisionId, bodyDigest } = document;
    const record = imported.entities.get(entityId)?.revisions.get(revisionId);
    expect(record?.references).toEqual([]);
    expect(record?.anchors.size).toBe(0);
    expect(record?.body).toBe(importedBody(scene, dialogue));
    expect(record?.meta.extensions['craft.import']).toMatchObject({ source_digest: document.sourceDigest, source_commit: commit });
    const pin = { entity_id: entityId, revision_id: revisionId };
    const origin = { path: scene, commit, digest: document.sourceDigest };
    expect(importLocations(imported.files, pin, origin, bodyDigest)).toEqual(document);
    expect(importLocations(imported.files, pin, origin, 'wrong')).toBeUndefined();
    const target = await registerLocal(f.app, operation.path);
    const manual = new ManualService(f.app), integrations = new IntegrationService(f.app);
    const run = await manual.tasks.start(target.id, { goal: 'Review the dialogue' });
    const baselineId = imported.project.default_baseline_id;
    const batch = await manual.executeAgentBatch(run.runId, { requestId: randomUUID(),
      expectedSnapshot: (await manual.tasks.project(run.runId)).fingerprint,
      items: ['first', 'later'].map(id => ({ temporaryId: id, title: id, body: id })) },
      { baselineId, source: { entityId, revisionId } }, 'fake', [[], []]);
    const first = batch.items[0]?.proposalId, later = batch.items[1]?.proposalId;
    if (!first || !later) throw Error('Missing proposals');
    await manual.execute(run.runId, (await manual.tasks.project(run.runId)).fingerprint, randomUUID(),
      { type: 'disposition', proposalId: later, disposition: 'hold' });
    const preview = await integrations.prepare(run.runId, randomUUID(), [first]);
    await integrations.apply(preview.id, preview.token);
    const resumed = await manual.tasks.resume(target.id, run.taskId, 'refs/heads/' + run.branch, preview.sourceCommit);
    const inspection = await manual.inspect(resumed.runId);
    expect(inspection.dispositions).toEqual({ [first]: 'integrated', [later]: 'hold' });
    const detail = await manual.proposal(resumed.runId, later, { change: 0, baselineId, snapshot: inspection.reviewSnapshot });
    expect(detail.sources[0]?.imported?.document).toEqual(document);
    expect(fingerprint(await captureFiles(f.root, false))).toBe(before);
    expect(await gitText(f.root, ['rev-parse', 'HEAD'])).toBe(commit);
  } finally { await removeWorkspaceFixture(f); }
}, 150000);
