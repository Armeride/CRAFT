import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RunKnowledge } from '../packages/agent-core/src/knowledge.js';
import { metricsSnapshot, resetMetrics } from '../packages/domain/src/instrumentation.js';
import { newId } from '../packages/project-fs/src/files.js';
import { registerLocal } from '../packages/tasks/src/projects.js';
import { TaskService } from '../packages/tasks/src/service.js';
import { commitAll, entityId, revisionId, writeScaleProject } from './scale-fixture.js';

const shape = { entities: 100, revisions: 3 };
const samples = 20;
const home = await mkdtemp(join(tmpdir(), 'craft-agent-read-'));
try {
  const root = join(home, 'project'), app = join(home, 'app');
  await writeScaleProject(root, shape);
  await commitAll(root, 'agent read fixture');
  const registration = await registerLocal(app, root);
  const run = await new TaskService(app).start(registration.id, { goal: 'Measure bound knowledge reads' });
  const source = { entityId: entityId(1), revisionId: revisionId(1, 2) };
  const now = new Date().toISOString();
  const knowledge = new RunKnowledge(app, {
    version: 1, id: newId('agent'), provider: 'fake', runId: run.runId, registrationId: registration.id,
    installationVersion: null, requestDigest: '', state: 'running', prompt: '', message: '', events: [],
    lastSequence: 0, pending: null, source, baselineId: 'baseline_main', createdAt: now, updatedAt: now,
  });
  try {
    await knowledge.initialize();
    const measure = async (tool: string, input: Record<string, unknown>) => {
      await knowledge.call(tool, input);
      const first = knowledge.receipts.at(-1);
      if (first?.targets[0]?.revisionId !== source.revisionId) throw new Error('Missing revision evidence');
      resetMetrics();
      const times: number[] = [];
      await Array.from({ length: samples }).reduce<Promise<void>>(async (previous) => {
        await previous;
        const start = performance.now();
        await knowledge.call(tool, input);
        times.push(performance.now() - start);
        const last = knowledge.receipts.at(-1);
        if (last?.snapshotToken !== first.snapshotToken || last.resultDigest !== first.resultDigest) throw new Error('Unstable read');
      }, Promise.resolve());
      times.sort((a, b) => a - b);
      const metrics = metricsSnapshot();
      console.log(JSON.stringify({ tool, view: first.view, samples, p50Ms: times[9], p95Ms: times[18],
        canonical: metrics['fs.captureFiles.canonical']?.calls ?? 0, all: metrics['fs.captureFiles.all']?.calls ?? 0,
        committed: metrics['git.readCommittedFiles.canonical']?.calls ?? 0 }));
    };
    await measure('entity.get', source);
    await measure('context.build', {});
    await measure('entity.get', { ...source, view: 'basis' });
  } finally { await knowledge.close(); }
} finally { await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
