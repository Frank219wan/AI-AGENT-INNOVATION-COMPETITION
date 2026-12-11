import type { z } from "zod";

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: z.ZodType;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface LlmRequest {
  model: string;
  messages: LlmMessage[];
  tools: ToolDefinition[];
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  toolCalls: ToolCall[];
  providerRequestId?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

// The runtime validates arguments before invoking any tool executor.
export interface LlmProvider {
  generate(request: LlmRequest): Promise<LlmResponse>;
}
