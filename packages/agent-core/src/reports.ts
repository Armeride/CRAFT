import type { BaselineAnalysis } from "../../domain/src/analysis.js";
import { canonicalJson } from "../../domain/src/canonical.js";
import { fileFailure, hash } from "../../project-fs/src/files.js";
import { serializeToolResult } from "./metrics.js";

const budget = 32 * 1024;
type Report = {
  tool: "project.validate" | "context.coverage";
  executionId: string;
  view: "working" | "basis";
  snapshotToken: string;
  cursor: unknown;
  summaryOnly?: boolean;
};

// Even one node's propagation paths can exceed a page. Keep ordinary entries
// structured, and split a single oversized entry into lossless JSON fragments.
function* parts(entries: Iterable<unknown>) {
  let entry = 0;
  for (const item of entries) {
    if (Buffer.byteLength(serializeToolResult(item)) < budget / 2) yield item;
    else {
      const points = Array.from(JSON.stringify(item));
      const size = 2048;
      for (let i = 0; i < points.length; i += size) {
        yield { fragment: { entry, part: i / size, last: i + size >= points.length, json: points.slice(i, i + size).join("") } };
      }
    }
    entry++;
  }
}

export interface ReportPage<T> {
  view: Report["view"];
  snapshotToken: string;
  summary: T;
  rows?: unknown[];
  next?: { tool: Report["tool"]; arguments: { view: Report["view"]; cursor: string; mode?: string } };
}

export function reportPage<T extends object>(request: Report, summary: T, entries: Iterable<unknown>): ReportPage<T> {
  const { tool, executionId, view, snapshotToken, cursor, summaryOnly } = request;
  const binding = hash(canonicalJson([tool, executionId, view, snapshotToken, summary]));
  const at = (offset: number) => String(offset) + "." + hash(binding + "." + String(offset));
  const start = typeof cursor === "string" ? Number(cursor.split(".")[0]) : 0;
  const stale = () => fileFailure("BASE_CHANGED", "Refresh the report", "project.yaml");
  if (cursor !== undefined && (summaryOnly || cursor !== at(start))) throw stale();
  const next = (offset: number) => ({ tool, arguments: { view, cursor: at(offset),
    ...(tool === "project.validate" ? { mode: "details" } : {}) } });
  const rows: unknown[] = [];
  const base = { view, snapshotToken, summary };
  if (summaryOnly) return { ...base, next: next(0) };
  let position = 0;
  for (const item of parts(entries)) {
    if (position++ < start) continue;
    const candidate = { ...base, rows: [...rows, item], next: next(position) };
    if (rows.length === 24 || Buffer.byteLength(serializeToolResult(candidate)) > budget) {
      if (!rows.length) throw fileFailure("CONTEXT_LIMIT", "Report entry exceeds budget", "project.yaml");
      return { ...base, rows, next: next(position - 1) };
    }
    rows.push(item);
  }
  if (start && !rows.length) throw stale();
  return { ...base, rows };
}

function* validationEntries(analysis: BaselineAnalysis) {
  for (const value of analysis.diagnostics) yield { kind: "diagnostic", value };
  for (const [key, value] of Object.entries(analysis.nodes)) yield { kind: "node", key, value };
  for (const value of analysis.updates) yield { kind: "update", value };
  for (const value of analysis.components) yield { kind: "component", value };
  for (const value of analysis.contexts) yield { kind: "context", value };
}

export function validationPage(analysis: BaselineAnalysis, request: Report) {
  const { baselineId, releaseEligible, diagnostics, nodes, updates, components, contexts } = analysis;
  const states = Object.values(nodes);
  return reportPage(request, {
    baselineId, releaseEligible, analysisDigest: hash(canonicalJson(analysis)),
    diagnostics: diagnostics.length, blockingDiagnostics: diagnostics.filter(item => item.blocksApproval).length,
    nodes: states.length, blockers: states.reduce((total, node) => total + node.blockers.length, 0),
    advisories: states.reduce((total, node) => total + node.advisories.length, 0),
    truncatedNodes: states.filter(node => node.truncated).length, updates: updates.length, components: components.length,
    contexts: contexts.length, invalidContexts: contexts.filter(item => !item.valid).length,
  }, validationEntries(analysis));
}
