// Local experiment only. The simulated reviewer gets a question and a scoped
// read function, never the Git tree, task service, provider or approval tools.
import { selectedRevision, type ProjectSnapshot, type RevisionRecord } from '../packages/domain/src/model.js';
import { storyContext } from '../packages/domain/src/story.js';
import { rawObject } from '../packages/project-fs/src/content.js';
import { loadCommittedProject } from '../packages/project-fs/src/git-baseline.js';
import type { Task } from '../packages/schema/src/generated.js';
import { handoff, preview } from '../packages/tasks/src/handoff.js';
import type { FollowUp } from '../packages/tasks/src/handoff-contracts.js';
import { analysisOf } from '../packages/tasks/src/manual.js';

export type Scenario = 'scene' | 'sourcebook' | 'game';
export type Lane = 'primary' | 'cross';
type Mode = 'single' | 'parallel';
type Resource = 'passage' | Lane;
type Facts = Record<string, string>;
type Call = (tool: string, resource: string) => string;
interface Source {
  path: string;
  commit: string;
  taskId: string;
  scenario: Scenario;
  request: FollowUp;
  target: ProjectSnapshot;
}
interface Observation {
  lane: Lane;
  field: string;
  expected: string;
  actual: string;
}
interface Report {
  lane: Lane;
  state: 'complete' | 'interrupted' | 'failed';
  observations: Observation[];
  evidence: Resource[];
}

function scene(snapshot: ProjectSnapshot, baseline: string, lane: Lane): Facts {
  const view = storyContext(snapshot, baseline, {}, analysisOf(snapshot, baseline), {
    sequenceId: 'seq_main', sceneId: 'ent_third', boundary: 'after', mode: 'working', characterId: 'ent_abcde',
  }, 'character');
  const fact = view.disclosures[0];
  if (view.disclosures.length !== 1 || !fact?.attitude || view.worldTick === null) throw Error('Missing disclosure');
  return lane === 'primary' ? { attitude: fact.attitude, perception: fact.text }
    : { tick: String(view.worldTick), perception: fact.text };
}

function quantity(record: RevisionRecord, key: string) {
  const parameters = record.meta.extensions['game_design']?.['parameters'];
  if (parameters && typeof parameters === 'object' && !Array.isArray(parameters)) {
    const value = parameters[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && value['unit'] === 'points' &&
        value['value_type'] === 'integer' && typeof value['value'] === 'number' && Number.isSafeInteger(value['value'])) {
      return { amount: value['value'], unit: value['unit'] };
    }
  }
  throw Error('Unknown quantity');
}

function game(snapshot: ProjectSnapshot, baseline: string, lane: Lane): Facts {
  const action = selectedRevision(snapshot, baseline, 'ent_dodge');
  const pool = selectedRevision(snapshot, baseline, 'ent_stamina');
  const modes = action.meta.scope.mode;
  const mode = modes?.[0];
  if (!mode || modes.length !== 1 || !action.references.some(({ value }) =>
    value.relation === 'depends_on' && value.target.entity_id === pool.meta.entity_id &&
    value.target.revision_id === pool.meta.revision_id)) throw Error('Unbound cost');
  const cost = quantity(action, 'cost');
  if (lane === 'primary') return { mode, unit: cost.unit };
  const capacity = quantity(pool, 'capacity');
  return { remaining: String(capacity.amount - cost.amount), unit: capacity.unit };
}

async function project(source: Source) {
  const snapshot = await loadCommittedProject(source.path, source.commit);
  const task = rawObject<Task>(snapshot.files, 'tasks/' + source.taskId + '/task.yaml');
  const saved = await handoff(snapshot, task, () => Promise.resolve(source.target), new Set());
  const request = saved.requests.find(row => row.id === source.request.id);
  if (!request || request.state !== 'open' || request.evidence !== 'current' ||
      request.digest !== source.request.digest || request.checkpointId !== source.request.checkpointId ||
      request.start !== source.request.start || request.end !== source.request.end ||
      request.entityId !== source.request.entityId || request.revisionId !== source.request.revisionId ||
      request.text !== source.request.text) throw Error('Stale request');
  const baseline = task.base.baseline_id;
  return (resource: Resource): string => {
    if (resource === 'passage') return preview(snapshot, task, request).excerpt;
    if (source.scenario === 'scene') return JSON.stringify(scene(snapshot, baseline, resource));
    if (source.scenario === 'game') return JSON.stringify(game(snapshot, baseline, resource));
    const [proposal] = saved.proposals;
    if (!proposal || saved.proposals.length !== 1) throw Error('Ambiguous proposal');
    const row = snapshot.entities.get(proposal.entityId)?.revisions.get(proposal.revisionId);
    const ref = row?.references[0]?.value;
    if (!ref) throw Error('Missing relationship');
    return JSON.stringify(resource === 'primary' ? { disposition: proposal.status, relation: ref.relation }
      : { linked: ref.target.entity_id, relation: ref.relation });
  };
}

// A single reviewer can reuse the passage. Two independent reviewers have
// private caches. The total budget in either case is four successful reads.
function session(resolve: (id: Resource) => string, lanes: Lane[], limit: number) {
  const cache = new Map<Resource, string>();
  const messages: string[] = [];
  const call: Call = (tool, resource) => {
    if (tool !== 'read' || (resource !== 'passage' && resource !== 'primary' && resource !== 'cross') ||
        (resource !== 'passage' && !lanes.includes(resource))) throw Error('Forbidden');
    const prior = cache.get(resource);
    if (prior !== undefined) return prior;
    if (cache.size >= limit) throw Error('Budget exceeded');
    const response = resolve(resource);
    messages.push(JSON.stringify({ tool, resource }), JSON.stringify({ resource, response }));
    cache.set(resource, response);
    return response;
  };
  return { call, messages };
}

function observe(lane: Lane, passage: string, facts: string) {
  const expected: unknown = JSON.parse(facts);
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) throw Error('Missing facts');
  const entries = passage.split(/\r?\n/).map(line => line.split('='));
  return Object.keys(expected).map(field => {
    const value: unknown = Reflect.get(expected, field);
    if (typeof value !== 'string') throw Error('Invalid fact');
    const lines = entries.filter(parts => parts[0] === field);
    const actual = lines.length === 1 ? lines[0]?.[1] : undefined;
    return { lane, field, expected: value, actual: actual ?? '' };
  });
}

interface Interruption {
  signal: AbortSignal;
  afterPassage: () => void;
}

function investigate(lane: Lane, call: Call, stop?: Interruption): Report {
  const evidence: Resource[] = [];
  try {
    if (stop?.signal.aborted) return { lane, state: 'interrupted', observations: [], evidence };
    const passage = call('read', 'passage');
    evidence.push('passage');
    stop?.afterPassage();
    if (stop?.signal.aborted) return { lane, state: 'interrupted', observations: [], evidence };
    const facts = call('read', lane);
    evidence.push(lane);
    return { lane, state: 'complete', observations: observe(lane, passage, facts), evidence };
  } catch {
    return { lane, state: 'failed', observations: [], evidence };
  }
}

export function score(reports: Report[], errors: string[]) {
  const observations = reports.flatMap(row => row.observations);
  const findings = new Set(observations.filter(row => row.expected !== row.actual).map(row => row.field));
  const conflicts = new Set(observations.filter(row => observations.some(other =>
    other.field === row.field && (other.expected !== row.expected || other.actual !== row.actual))).map(row => row.field));
  const missing = reports.flatMap(row => [
    ...row.evidence.includes('passage') ? [] : [row.lane + '/passage'],
    ...row.evidence.includes(row.lane) ? [] : [row.lane + '/facts'],
  ]);
  return {
    missing, conflicts: [...conflicts],
    missed: errors.filter(field => !findings.has(field)),
    falsePositives: [...findings].filter(field => !errors.includes(field)),
    unchecked: reports.filter(row => row.state !== 'complete').map(row => row.lane),
  };
}

export async function compare(source: Source, mode: Mode, stopCross?: Interruption) {
  const start = performance.now();
  const run = async (lanes: Lane[]) => {
    // A failed snapshot check must not cancel or disclose a sibling's work.
    const resolve = await project(source).catch(() => undefined);
    if (!resolve) {
      const reports: Report[] = lanes.map(lane => ({ lane, state: 'failed', observations: [], evidence: [] }));
      return { question: null, reports, messages: [] };
    }
    const { call, messages } = session(resolve, lanes, mode === 'single' ? 4 : 2);
    const question = { question: source.request.text, lanes };
    const reports = lanes.map(lane => investigate(lane, call, lane === 'cross' ? stopCross : undefined));
    return { question, reports, messages };
  };
  const runs = mode === 'single' ? [await run(['primary', 'cross'])]
    : await Promise.all([run(['primary']), run(['cross'])]);
  const wire = runs.map(item => [JSON.stringify(item.question), ...item.messages, JSON.stringify(item.reports)]);
  const reports = runs.flatMap(item => item.reports);
  const calls = runs.reduce((total, item) => total + item.messages.length / 2, 0);
  const transfer = wire.flat().reduce((sum, message) => sum + Buffer.byteLength(message), 0);
  return { reports, wire, calls, transfer, ms: performance.now() - start };
}

export function restrictedReader(lane: Lane, resolve: (id: Resource) => string) {
  return session(resolve, [lane], 2).call;
}
