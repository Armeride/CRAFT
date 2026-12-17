import type { AgentEvent, AgentExecution } from "./contracts.js";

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
}
