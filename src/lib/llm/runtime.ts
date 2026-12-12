import { COMPETITION_RULES } from "../business-rules";
import type { LlmMessage, LlmProvider, ToolDefinition } from "./provider";

export interface RuntimeTool<T = unknown> extends ToolDefinition {
  /** Runtime tools are read-only. Writes require a separate server approval executor. */
  execute(input: T): Promise<unknown>;
}

const READ_ONLY_TOOL_NAMES = new Set([
  "get_queue_status",
  "get_station_hours",
  "estimate_wait",
  "get_operations_metrics",
]);

export interface RuntimeResult {
  text: string;
  messages: LlmMessage[];
  toolCallCount: number;
  status:
    | "completed"
    | "invalid_tool"
    | "limit_reached"
    | "timeout"
    | "provider_unavailable";
}

export async function runAgent(options: {
  provider: LlmProvider;
  model: string;
  messages: LlmMessage[];
  tools: RuntimeTool[];
  maxToolCalls?: number;
  timeoutMs?: number;
}): Promise<RuntimeResult> {
  const maxToolCalls = Math.min(
    options.maxToolCalls ?? COMPETITION_RULES.agent.maxToolCallsPerRequest,
    COMPETITION_RULES.agent.maxToolCallsPerRequest,
  );
  const timeoutMs = Math.min(
    options.timeoutMs ?? COMPETITION_RULES.agent.totalTimeoutSeconds * 1000,
    COMPETITION_RULES.agent.totalTimeoutSeconds * 1000,
  );
  const deadline = Date.now() + timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const messages = [...options.messages];
  const tools = new Map(options.tools.map((tool) => [tool.name, tool]));
  let toolCallCount = 0;
  const seenCallIds = new Set<string>();

  try {
    if (
      tools.size !== options.tools.length ||
      !options.model.trim() ||
      options.tools.some((tool) => !READ_ONLY_TOOL_NAMES.has(tool.name))
    ) {
      throw new Error("Invalid runtime configuration");
    }
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0 || controller.signal.aborted) {
        return {
          text: "Agent request timed out.",
          messages,
          toolCallCount,
          status: "timeout",
        };
      }
      let response;
      try {
        response = await withinDeadline(
          options.provider.generate({
            model: options.model,
            messages,
            tools: options.tools.map(({ name, description, inputSchema }) => ({
              name,
              description,
              inputSchema,
            })),
            timeoutMs: remaining,
            signal: controller.signal,
          }),
          remaining,
        );
      } catch (error) {
        const timedOut = isTimeout(error, controller, deadline);
        return {
          text: timedOut
            ? "Agent request timed out."
            : "AI is temporarily unavailable.",
          messages,
          toolCallCount,
          status: timedOut ? "timeout" : "provider_unavailable",
        };
      }
      if (!response.toolCalls.length) {
        messages.push({ role: "assistant", content: response.text });
        return {
          text: response.text,
          messages,
          toolCallCount,
          status: "completed",
        };
      }
      if (toolCallCount + response.toolCalls.length > maxToolCalls) {
        return {
          text: "Agent tool-call limit reached.",
          messages,
          toolCallCount,
          status: "limit_reached",
        };
      }
      const prepared: { callId: string; tool: RuntimeTool; input: unknown }[] =
        [];
      const batchIds = new Set<string>();
      for (const call of response.toolCalls) {
        const tool = tools.get(call.name);
        if (
          !tool ||
          !call.id ||
          !call.name ||
          seenCallIds.has(call.id) ||
          batchIds.has(call.id)
        ) {
          return {
            text: "Invalid Agent tool call.",
            messages,
            toolCallCount,
            status: "invalid_tool",
          };
        }
        batchIds.add(call.id);
        let parsedArguments: unknown;
        try {
          parsedArguments =
            typeof call.arguments === "string"
              ? JSON.parse(call.arguments)
              : call.arguments;
        } catch {
          return {
            text: "Invalid Agent tool arguments.",
            messages,
            toolCallCount,
            status: "invalid_tool",
          };
        }
        const parsed = tool.inputSchema.safeParse(parsedArguments);
        if (!parsed.success) {
          return {
            text: "Invalid Agent tool arguments.",
            messages,
            toolCallCount,
            status: "invalid_tool",
          };
        }
        prepared.push({ callId: call.id, tool, input: parsed.data });
      }
      messages.push({
        role: "assistant",
        content: response.text,
        toolCalls: response.toolCalls,
      });
      for (const { callId, tool, input } of prepared) {
        toolCallCount++;
        seenCallIds.add(callId);
        try {
          const result = await withinDeadline(
            tool.execute(input),
            Math.max(0, deadline - Date.now()),
          );
          messages.push({
            role: "tool",
            toolCallId: callId,
            content: JSON.stringify(result),
          });
        } catch (error) {
          const timedOut = isTimeout(error, controller, deadline);
          return {
            text: timedOut
              ? "Agent request timed out."
              : "Agent data is temporarily unavailable.",
            messages,
            toolCallCount,
            status: timedOut ? "timeout" : "provider_unavailable",
          };
        }
      }
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

// Node timers may fire a millisecond before Date.now() reaches the deadline,
// so a deadline rejection is identified by its type, not by the clock.
class DeadlineError extends Error {}

function isTimeout(
  error: unknown,
  controller: AbortController,
  deadline: number,
): boolean {
  return (
    error instanceof DeadlineError ||
    controller.signal.aborted ||
    Date.now() >= deadline
  );
}

function withinDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) return Promise.reject(new DeadlineError("timeout"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineError("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
