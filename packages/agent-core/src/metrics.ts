import type { AgentEvent, AgentExecution } from "./contracts.js";

// Use the same escaped JSON text block for the byte budget and the HTTP response.
export function serializeToolResult(value: unknown, isError = false): string {
  return JSON.stringify({
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text", text: JSON.stringify(value) }],
  });
}

// Count duplicate nonempty bodies actually sent, separately from omitted bodies.
export function contextBodyCounts(result: unknown) {
  const none = { duplicateBodies: 0, omittedBodies: 0 };
  if (!result || typeof result !== "object" || !("draft" in result)) return none;
  if ("mode" in result && result.mode === "brief") {
    const source = "source" in result && result.source !== null;
    const draft = result.draft;
    const omitted = draft && typeof draft === "object" && "bodyOmitted" in draft;
    return { duplicateBodies: 0, omittedBodies: Number(source) + Number(Boolean(omitted)) };
  }
  if (!("context" in result) || !result.context || typeof result.context !== "object" || !("data" in result.context)) return none;
  const data = result.context.data;
  if (!data || typeof data !== "object" || !("body" in data)) return none;
  return { duplicateBodies: Number(Boolean(result.draft) && data.body === result.draft), omittedBodies: 0 };
}

// Provider events may repeat MCP lifecycle notifications. Only the managed
// call boundary supplies a measured duration, including the knowledge queue.
export function collectMetrics(
  metrics: NonNullable<AgentExecution["metrics"]>,
  event: Omit<AgentEvent, "sequence" | "createdAt">,
): void {
  if (event.type === "usage.updated" && event.usage) {
    // Both adapters report cumulative counts for this execution.
    metrics.usage = { ...event.usage };
  }
  if (event.type !== "tool.completed" || !event.tool || event.durationMs === undefined) return;
  let row = metrics.tools.find((item) => item.name === event.tool);
  if (!row) {
    row = { name: event.tool, calls: 0, failures: 0, totalMs: 0, maxMs: 0 };
    metrics.tools.push(row);
  }
  row.calls++;
  if (event.code) row.failures++;
  row.totalMs += event.durationMs;
  row.maxMs = Math.max(row.maxMs, event.durationMs);
  const sample = event.transfer;
  if (!sample) return;
  const sum = row.transfer ??= {
    calls: 0, requestBytes: 0, responseBytes: 0, resultBytes: 0, duplicateBodies: 0, omittedBodies: 0,
    maxRequestBytes: 0, maxResponseBytes: 0, maxResultBytes: 0,
  };
  sum.calls++;
  sum.requestBytes += sample.requestBytes;
  sum.responseBytes += sample.responseBytes;
  sum.resultBytes += sample.resultBytes;
  sum.duplicateBodies += sample.duplicateBodies;
  sum.omittedBodies += sample.omittedBodies;
  sum.maxRequestBytes = Math.max(sum.maxRequestBytes, sample.requestBytes);
  sum.maxResponseBytes = Math.max(sum.maxResponseBytes, sample.responseBytes);
  sum.maxResultBytes = Math.max(sum.maxResultBytes, sample.resultBytes);
}
