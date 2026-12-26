import type { FastifyInstance } from 'fastify';
import { captureFiles, hash } from '../../packages/project-fs/src/files.js';
import { canonicalJson } from '../../packages/domain/src/canonical.js';
import { repositoryGuard, assertSourceUnchanged } from '../../packages/git-workspace/src/worktree.js';
import { HttpCommands } from './commands.js';
import { join } from 'node:path';
import { getRegistration, registerLocal, cloneProject } from '../../packages/tasks/src/projects.js';
import type { ImportReview } from '../../packages/tasks/src/import-contracts.js';
import { importDocuments, isImportDocumentPath, preflightImport } from '../../packages/tasks/src/import.js';
import { discoverTasks } from '../../packages/tasks/src/discovery.js';
import { TaskService } from '../../packages/tasks/src/service.js';
import { outputRequestSchema, type OutputRequest } from '../../packages/tasks/src/output-checks.js';
import { readCommittedFiles } from '../../packages/project-fs/src/git-baseline.js';
import { loadProject } from '../../packages/project-fs/src/project.js';
import { rawObject } from '../../packages/project-fs/src/content.js';
import { gitText } from '../../packages/git-workspace/src/git.js';
import { assertIntegrationReady } from '../../packages/tasks/src/integration-state.js';
import { createProductionRegistry, inspectVersions } from '../../packages/migrations/src/registry.js';
import { startMigration } from '../../packages/migrations/src/engine.js';
import type { VersionSet } from '../../packages/migrations/src/types.js';
import type { ProjectChoice } from './contracts.js';
interface Options { appData: string; authorize: (id: string) => void; changed?: (registrationId: string, type: string, runId?: string) => Promise<void>; attach: (id: string) => Promise<ProjectChoice>; withProject: <T>(id: string, action: () => Promise<T>) => Promise<T> }
const string = { type: 'string', minLength: 1, maxLength: 4096 }, identifier = { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,255}$' }, params = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: identifier } };
export async function registerLibraryRoutes(app: FastifyInstance, options: Options) {
  const commands = new HttpCommands(options.appData);
  const inspected = new Set<string>(), tasks = new TaskService(options.appData);
  async function inspection(id: string) { inspected.add(id); const registration = await getRegistration(options.appData, id), files = registration.head ? await readCommittedFiles(registration.root, registration.head, false) : new Map(); const documents = [...files.values()].filter(file => isImportDocumentPath(file.path) && file.text !== undefined).map(file => file.path).slice(0, 2000); const choice = registration.status === 'ready' ? await options.attach(id) : null; return { registration, documents, choice }; }
  function authorized(id: string) { if (!inspected.has(id)) options.authorize(id); }
  app.post<{ Body: { root: string } }>('/api/library/inspect', { schema: { body: { type: 'object', additionalProperties: false, required: ['root'], properties: { root: string } } } }, async request => inspection((await registerLocal(options.appData, request.body.root)).id));
  app.post<{ Body: { url: string } }>('/api/library/clone', { schema: { body: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: string } } } }, async request => commands.execute(request.headers['x-craft-request-id'], 'clone', request.body, async () => inspection((await cloneProject(options.appData, request.body.url)).id)));
  type Selection = { registrationId: string; paths: string[]; name: string; narrative?: boolean };
  const paths = { type: 'array', minItems: 1, maxItems: 200, items: string };
  const selection = { registrationId: identifier, paths, name: string, narrative: { type: 'boolean' } };
  const body = { type: 'object', additionalProperties: false, required: ['registrationId', 'paths', 'name'] };
  const review = { type: 'object', additionalProperties: false, required: ['id', 'token'],
    properties: { id: { type: 'string', pattern: '^review_[a-f0-9-]{36}$' }, token: { type: 'string', pattern: '^[a-f0-9]{64}$' } } };
  const config = { rateLimit: { max: 10, timeWindow: 60_000 } };
  app.post<{ Body: Selection & { commit?: string } }>('/api/library/import/preflight', {
    config, schema: { body: { ...body, properties: { ...selection, commit: { type: 'string', pattern: '^(?:[a-f0-9]{40}|[a-f0-9]{64})$' } } } },
  }, async request => {
    const input = request.body;
    authorized(input.registrationId);
    await assertIntegrationReady(options.appData, input.registrationId);
    return preflightImport(options.appData, input.registrationId, input.paths, input.name, input.narrative, input.commit);
  });
  app.post<{ Body: Selection & { review?: ImportReview } }>('/api/library/import', {
    config, schema: { body: { ...body, properties: { ...selection, paths: { ...paths, uniqueItems: true }, review } } },
  }, async request => {
    const input = request.body;
    authorized(input.registrationId);
    return commands.execute(request.headers['x-craft-request-id'], 'import:' + input.registrationId, input, async () => {
      const operation = await options.withProject(input.registrationId, async () => {
        await assertIntegrationReady(options.appData, input.registrationId);
        return importDocuments(options.appData, input.registrationId, input.paths, input.name, input.narrative, input.review);
      });
      const registration = await registerLocal(options.appData, operation.path);
      const source = await getRegistration(options.appData, input.registrationId);
      const before = await readCommittedFiles(source.root, operation.basisCommit, false);
      const imported = await loadProject(operation.path);
      const baselineId = [...imported.baselines.values()].find(value => !before.has(value.path))?.value.id;
      return { operation, choice: await options.attach(registration.id), baselineId };
    });
  });
  app.get<{ Params: { id: string } }>('/api/projects/:id/working-changes', { schema: { params } }, async request => { options.authorize(request.params.id); return options.withProject(request.params.id, async () => { await assertIntegrationReady(options.appData, request.params.id); const registration = await getRegistration(options.appData, request.params.id), guard = await repositoryGuard(registration.root, false), before = await readCommittedFiles(registration.root, guard.commit, false), current = await captureFiles(registration.root, false), paths = [...new Set([...before.keys(), ...current.keys()])].filter(path => before.get(path)?.digest !== current.get(path)?.digest).sort(); await assertSourceUnchanged(guard); return { paths: paths.slice(0, 2000), truncated: paths.length > 2000, token: hash(canonicalJson(guard)) }; }); });
  app.get<{ Params: { id: string } }>('/api/projects/:id/checkpoints', { schema: { params } }, async request => { options.authorize(request.params.id); const registration = await getRegistration(options.appData, request.params.id); return discoverTasks(registration.root, registration.projectId!); });
  app.post<{ Params: { id: string }; Body: { taskId: string; ref: string; commit: string } }>('/api/projects/:id/resume', { schema: { params, body: { type: 'object', additionalProperties: false, required: ['taskId', 'ref', 'commit'], properties: { taskId: identifier, ref: string, commit: { type: 'string', pattern: '^(?:[a-f0-9]{40}|[a-f0-9]{64})$' } } } } }, async request => { options.authorize(request.params.id); return commands.execute(request.headers['x-craft-request-id'], 'resume:' + request.params.id, request.body, () => options.withProject(request.params.id, () => tasks.resume(request.params.id, request.body.taskId, request.body.ref, request.body.commit))); });
  app.post<{ Params: { id: string }; Body: { goal: string; baselineId: string; outputChecks?: OutputRequest[]; includeWorkingPaths?: string[]; expectedWorkingFingerprint?: string } }>('/api/projects/:id/tasks', { schema: { params, body: { type: 'object', additionalProperties: false, required: ['goal', 'baselineId'], properties: { goal: string, baselineId: identifier, outputChecks: { type: 'array', maxItems: 12, items: outputRequestSchema }, includeWorkingPaths: { type: 'array', maxItems: 200, uniqueItems: true, items: string }, expectedWorkingFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' } } } } }, async request => { options.authorize(request.params.id); return commands.execute(request.headers['x-craft-request-id'], 'task:' + request.params.id, request.body, async () => { const run = await options.withProject(request.params.id, () => tasks.start(request.params.id, request.body)); await tasks.saveDraft(run.runId, 'ui-draft.md', '', null); await options.changed?.(run.registrationId, 'task.changed', run.runId); return run; }); });
  app.get<{ Params: { id: string } }>('/api/projects/:id/migration', { schema: { params } }, async request => {
    options.authorize(request.params.id); const registration = await getRegistration(options.appData, request.params.id), commit = await gitText(registration.root, ['rev-parse', 'HEAD']), files = await readCommittedFiles(registration.root, commit, false), registry = createProductionRegistry(), current = inspectVersions(files), plan = await registry.preflight(registry.read(files), current);
    return { current, support: registry.supportTable(), plan, reports: [...files.keys()].filter(path => /^migrations\/attestations\/[^/]+\.json$/.test(path)).slice(-100).map(path => ({ path, report: rawObject<{ report: unknown }>(files, path).report })) };
  });
  app.post<{ Params: { id: string }; Body: { target: VersionSet; run: boolean } }>('/api/projects/:id/migration', { schema: { params, body: { type: 'object', additionalProperties: false, required: ['target', 'run'], properties: { target: { type: 'object', required: ['core'], maxProperties: 100, additionalProperties: { type: 'integer', minimum: 1 } }, run: { type: 'boolean' } } } } }, async request => {
    options.authorize(request.params.id); const registration = await getRegistration(options.appData, request.params.id), registry = createProductionRegistry();
    if (request.body.run) return commands.execute(request.headers['x-craft-request-id'], 'migration:' + request.params.id, request.body, () => options.withProject(request.params.id, async () => { await assertIntegrationReady(options.appData, request.params.id); return startMigration({ repositoryRoot: registration.root, managedRoot: join(options.appData, 'migrations'), registry, target: request.body.target }); }));
    const commit = await gitText(registration.root, ['rev-parse', 'HEAD']), source = registry.read(await readCommittedFiles(registration.root, commit, false)); return { plan: await registry.preflight(source, request.body.target) };
  });
}
