import type { BaselineAnalysis, QueryScope } from "../../domain/src/analysis.js";
import type { ProjectSnapshot, RevisionRecord, SnapshotTarget } from "../../domain/src/model.js";
import { applicableRecords, keyOf, recordConfidence, selectedPin, targetEquals, targetOf } from "../../domain/src/selected.js";
import { readStoryQuery, storyContext } from "../../domain/src/story.js";
import { gameContext } from "../../domain/src/game.js";
import { hash } from "../../project-fs/src/files.js";
import { SectionIndex } from "./sections.js";
import { lexicalMatch, normalize } from "./search-ranking.js";
import { isRevisionPair } from "./types.js";

function symbols(text: string) {
  const body = normalize(text);
  // Korean particles may follow a Latin parameter or entity ID without a space.
  const names = new Set(body.match(/[\p{L}\p{N}_-]+|[\p{Sm}\p{Sc}]/gu));
  for (const token of body.match(/[a-z0-9_-]+|\p{Script=Greek}+/gu) ?? []) names.add(token);
  return names;
}
type Reason = "source" | "scene" | "character" | "state" | "knowledge" | "fact" | "disclosure" |
  "reference" | "decision" | "observation" | "reverse" | "identifier" | "alias" | "parameter" | "title" | "heading" | "text";
interface Candidate {
  target: { entityId: string; revisionId: string };
  kind: string;
  certainty: ReturnType<typeof recordConfidence> | "disclosed";
  status?: string;
  bodyDigest: string;
  start: number;
  end: number;
  anchor?: string;
  digest: string;
  reasons: Reason[];
}
type Omission = { reason: "unavailable" | "no_section" | "no_match" | "timeline"; target?: SnapshotTarget };

export interface EvidenceSelection {
  unit: "codePoint";
  required: Candidate[];
  related: Candidate[];
  omitted: { missing: Omission[]; moreMissing: number; required: number; related: number };
  scope?: QueryScope;
  worldTick?: number | null;
}

// Unfiltered rows may split a long line. Join adjacent chunks only for a match
// spanning their boundary, keeping the original offsets and bytes for context.read.
function* matchingRows(index: SectionIndex, digest: string, body: string, term: string, anchor?: string) {
  let previous;
  for (const row of index.find(digest, body, anchor ? { anchor } : {})) {
    const matches = normalize(row.text).includes(term);
    if (!matches && previous && previous.line === row.line && normalize(previous.text + row.text).includes(term)) {
      yield { row: { ...previous, text: previous.text + row.text, end: row.end }, matches: true };
    } else {
      yield { row, matches };
    }
    previous = matches ? undefined : row;
  }
}

function headingPassage(index: SectionIndex, digest: string, body: string, term: string) {
  let first;
  for (const { row, matches } of matchingRows(index, digest, body, term)) {
    if (!matches) continue;
    if (/^ {0,3}#{1,6}[ \t]/.test(row.text)) return row;
    first ??= row;
  }
  return first;
}

function passage(index: SectionIndex, digest: string, body: string, term: string, anchor?: string) {
  let first, content, heading;
  // Keep a calculation's consecutive numbered steps in their original order.
  let steps: { start: number; end: number; text: string; anchor?: string } | undefined;
  for (const { row, matches } of matchingRows(index, digest, body, term, anchor)) {
    if (steps) {
      if (row.end - steps.start > 4096 || !/^\s*\d+[.)]\s/u.test(row.text)) return steps;
      steps = { ...steps, text: steps.text + row.text, end: row.end };
      continue;
    }
    if (!row.text.trim() || /^<a\s+id=/.test(row.text.trim())) continue;
    first ??= row;
    if (row.text.startsWith("#")) {
      if (matches) heading ??= row;
      continue;
    }
    content ??= row;
    if (matches) steps = row;
  }
  return steps ?? heading ?? content ?? first;
}

class Ranking {
  readonly index = new SectionIndex();
  readonly entries = new Map<string, { score: number; item: Candidate }>();
  readonly missing: Omission[] = [];
  constructor(readonly term: string) {}

  add(key: string, score: number, item: Candidate) {
    const existing = this.entries.get(key);
    if (!existing) {
      this.entries.set(key, { score, item });
      return;
    }
    const reasons = [...new Set([...existing.item.reasons, ...item.reasons])];
    if (score > existing.score) this.entries.set(key, { score, item: { ...item, reasons } });
    else existing.item.reasons = reasons;
  }

  finish(): EvidenceSelection {
    const ordered = [...this.entries].sort(([a, x], [b, y]) => y.score - x.score || a.localeCompare(b, "en"));
    const required = ordered.filter(([, row]) => row.score === 100).map(([, row]) => row.item);
    const related = ordered.filter(([, row]) => row.score < 100).map(([, row]) => row.item);
    return {
      unit: "codePoint", required: required.slice(0, 32), related: related.slice(0, 10),
      omitted: { missing: this.missing.slice(0, 32), moreMissing: Math.max(0, this.missing.length - 32),
        required: Math.max(0, required.length - 32), related: Math.max(0, related.length - 10) },
    };
  }
}

function location(bodyDigest: string, row: NonNullable<ReturnType<typeof passage>>) {
  return { bodyDigest, start: row.start, end: row.end, digest: hash(row.text), ...(row.anchor ? { anchor: row.anchor } : {}) };
}

// Only projected documents enter this path. Offsets refer to the body returned by restricted entity.get.
export function selectDisclosures(documents: Iterable<{ entityId: string; revisionId: string; body: string }>,
  args: Record<string, unknown>, worldTick: number | null): EvidenceSelection {
  if (args["kind"] !== "scene" || typeof args["text"] !== "string" || !args["text"].trim()) throw new Error("CONTEXT_FORBIDDEN");
  const ranking = new Ranking(normalize(args["text"]));
  for (const { entityId, revisionId, body } of documents) {
    if (!normalize(body).includes(ranking.term)) continue;
    const digest = hash(body);
    const row = passage(ranking.index, digest, body, ranking.term);
    if (row) ranking.add(entityId, 100, { target: { entityId, revisionId }, kind: "disclosure",
      certainty: "disclosed", ...location(digest, row), reasons: ["disclosure"] });
  }
  if (!ranking.entries.size) ranking.missing.push({ reason: "no_match" });
  return { ...ranking.finish(), worldTick };
}

class AuthorRanking extends Ranking {
  readonly records: Map<string, RevisionRecord>;
  constructor(readonly snapshot: ProjectSnapshot, readonly analysis: BaselineAnalysis, readonly scope: QueryScope, term: string) {
    super(term);
    this.records = applicableRecords(snapshot, analysis.baselineId, scope);
  }

  kind(record: RevisionRecord) {
    return this.snapshot.entities.get(record.meta.entity_id)?.value.kind ?? "document";
  }

  pin(target: SnapshotTarget, reason: Reason, score = 100, term = this.term) {
    const record = selectedPin(this.records, target);
    const file = record && this.snapshot.files.get(record.bodyPath);
    if (!record || !file) {
      this.missing.push({ target, reason: "unavailable" });
      return;
    }
    const row = reason === "heading" && !target.anchor_id
      ? headingPassage(this.index, file.digest, record.body, term)
      : passage(this.index, file.digest, record.body, term, target.anchor_id);
    if (!row) {
      this.missing.push({ target, reason: "no_section" });
      return;
    }
    this.add(keyOf(target) + "/" + (row.anchor ?? ""), score, {
      target: { entityId: target.entity_id, revisionId: target.revision_id },
      kind: this.kind(record), status: record.meta.status, certainty: recordConfidence(record, this.analysis),
      ...location(file.digest, row), reasons: [reason],
    });
  }

  match(record: RevisionRecord, reverse = false) {
    const target = targetOf(record);
    const hit = lexicalMatch(record, this.term);
    if (reverse) this.pin(target, "reverse", 20);
    if (hit) this.pin(target, hit.reason, reverse ? Math.min(99, hit.score + 10) : hit.score);
  }
}

function sceneEvidence(ranking: AuthorRanking, input: unknown) {
  const query = readStoryQuery(input);
  const { snapshot, analysis, scope, records } = ranking;
  const story = storyContext(snapshot, analysis.baselineId, scope, analysis, query);
  if (!("facts" in story)) throw new Error("QUERY_ARGUMENT_INVALID");
  const scene = records.get(query.sceneId);
  if (scene) ranking.pin(targetOf(scene), "scene");
  const actor = query.characterId && records.get(query.characterId);
  if (actor) ranking.pin(targetOf(actor), "character");
  if (story.issues.length || story.state?.issues.length) ranking.missing.push({ reason: "timeline" });
  for (const cell of story.state?.cells ?? []) {
    if (cell.source) ranking.pin(cell.source, "state");
    if (cell.evidence) ranking.pin(cell.evidence, "state");
  }
  selectFacts(ranking, story.facts, scene);
  return { ...ranking.finish(), scope, worldTick: story.worldTick };
}

function selectFacts(ranking: AuthorRanking, facts: Extract<ReturnType<typeof storyContext>, { facts: unknown }>["facts"], scene?: RevisionRecord) {
  for (const fact of facts) {
    if (fact.knowledge) ranking.pin(fact.knowledge, "knowledge");
    if (fact.evidence) ranking.pin(fact.evidence, "knowledge");
    if (!fact.occurred) continue;
    const record = selectedPin(ranking.records, fact.target);
    if (scene?.references.some(ref => targetEquals(ref.value.target, fact.target))) ranking.pin(fact.target, "fact");
    else if (record) ranking.match(record);
  }
}

function expand(ranking: AuthorRanking, source: RevisionRecord, record: RevisionRecord, words: Set<string>) {
  const target = targetOf(record);
  if (words.has(target.entity_id) || words.has(target.revision_id)) ranking.pin(target, "identifier");
  if (words.has(normalize(record.meta.title))) ranking.pin(target, "title");
  const alias = record.meta.aliases?.find(value => words.has(normalize(value)));
  if (alias) ranking.pin(target, "alias", 100, normalize(alias));
  const reverse = record.references.some(ref => targetEquals(ref.value.target, targetOf(source)));
  const decision = reverse && ranking.kind(record) === "decision";
  if (decision) ranking.pin(target, "decision");
  ranking.match(record, reverse && !decision);
}

function gameEvidence(ranking: AuthorRanking, source: RevisionRecord, words: Set<string>) {
  const { snapshot, scope, analysis } = ranking;
  const game = gameContext(snapshot, analysis.baselineId, scope, analysis);
  if (!game.rules.some(rule => targetEquals(rule.target, targetOf(source)))) throw new Error("QUERY_ARGUMENT_INVALID");
  for (const rule of game.rules) {
    if (targetEquals(rule.target, targetOf(source))) continue;
    const parameter = Object.keys(rule.quantities).find(name => words.has(normalize(name)));
    if (parameter) ranking.pin(rule.target, "parameter", 100, normalize(parameter));
  }
  const observations = game.observations.filter(item => targetEquals(item.rule.target, targetOf(source)));
  return observations.map(item => item.target);
}

function documentEvidence(ranking: AuthorRanking, kind: string, target: unknown) {
  if (!isRevisionPair(target)) throw new Error("QUERY_ARGUMENT_INVALID");
  const pin = { entity_id: target.entityId, revision_id: target.revisionId };
  const source = selectedPin(ranking.records, pin);
  if (!source) throw new Error("ENTITY_NOT_SELECTED");
  if (ranking.kind(source) === "game.observation") throw new Error("QUERY_ARGUMENT_INVALID");
  const words = symbols(source.body);
  ranking.pin(pin, "source");
  const observations = kind === "game" ? gameEvidence(ranking, source, words) : [];
  const allowed = new Set(observations.map(keyOf));
  for (const [id, record] of ranking.records)
    if (ranking.kind(record) === "game.observation" && !allowed.has(keyOf(targetOf(record)))) ranking.records.delete(id);
  for (const observation of observations) ranking.pin(observation, "observation");
  pinReferences(ranking, source);
  for (const record of ranking.records.values()) {
    if (record === source || ranking.kind(record) === "game.observation") continue;
    expand(ranking, source, record, words);
  }
  return { ...ranking.finish(), scope: ranking.scope };
}

function pinReferences(ranking: AuthorRanking, source: RevisionRecord) {
  for (const { value } of source.references) {
    if (["compares", "replaces"].includes(value.relation)) continue;
    const record = selectedPin(ranking.records, value.target);
    if (record && ranking.kind(record) === "decision") ranking.pin(value.target, "decision");
    else if (value.relation !== "related_to" || source.body.includes("[[ref:" + value.reference_id + "]]"))
      ranking.pin(value.target, "reference");
    else if (record) ranking.pin(value.target, "reference", 70);
  }
}

export function selectEvidence(snapshot: ProjectSnapshot, analysis: BaselineAnalysis, scope: QueryScope, args: Record<string, unknown>) {
  const { text, kind } = args;
  if (typeof text !== "string" || !text.trim()) throw new Error("QUERY_ARGUMENT_INVALID");
  const ranking = new AuthorRanking(snapshot, analysis, scope, normalize(text));
  if (kind === "scene") return sceneEvidence(ranking, args["story"]);
  if (kind !== "game" && kind !== "sourcebook") throw new Error("QUERY_ARGUMENT_INVALID");
  return documentEvidence(ranking, kind, args["target"]);
}
