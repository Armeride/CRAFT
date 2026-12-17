import { expect, it } from "vitest";
import type { AgentExecution } from "./contracts.js";
import { collectMetrics } from "./metrics.js";

it("keeps cumulative usage and managed call totals independent of the event window", () => {
  const metrics: NonNullable<AgentExecution["metrics"]> = { tools: [] };
  collectMetrics(metrics, { type: "usage.updated", usage: { inputTokens: 12 } });
  collectMetrics(metrics, { type: "usage.updated", usage: { inputTokens: 20, outputTokens: 0 } });
  const tool = "entity.get";
  collectMetrics(metrics, { type: "tool.completed", tool });
  collectMetrics(metrics, { type: "tool.completed", tool, durationMs: 7 });
  collectMetrics(metrics, { type: "tool.completed", tool, durationMs: 12, code: "SOURCE_CHANGED" });
  collectMetrics(metrics, { type: "tool.completed", tool: "context.build", durationMs: 0 });
  for (let i = 0; i < 501; i++) collectMetrics(metrics, { type: "message.delta", text: "private" });
  expect(metrics).toEqual({
    usage: { inputTokens: 20, outputTokens: 0 },
    tools: [
      { name: tool, calls: 2, failures: 1, totalMs: 19, maxMs: 12 },
      { name: "context.build", calls: 1, failures: 0, totalMs: 0, maxMs: 0 },
    ],
  });
});
