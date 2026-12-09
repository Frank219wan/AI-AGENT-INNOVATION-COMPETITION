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
}

export interface LlmRequest {
  model: string;
  messages: LlmMessage[];
  tools: ToolDefinition[];
  timeoutMs: number;
}

export interface LlmResponse {
  text: string;
  toolCalls: ToolCall[];
  providerRequestId?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

// Provider implementations belong to Member 1. The runtime must validate
// arguments against ToolDefinition.inputSchema before invoking server tools.
export interface LlmProvider {
  generate(request: LlmRequest): Promise<LlmResponse>;
}
