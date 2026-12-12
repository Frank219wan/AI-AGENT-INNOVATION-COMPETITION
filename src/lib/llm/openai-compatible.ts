import { z } from "zod";
import type { LlmProvider, LlmRequest, LlmResponse } from "./provider";

const responseSchema = z.object({
  id: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .optional(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .optional(),
});

/** Server-only adapter. Credentials and endpoint come from trusted environment configuration. */
export function createOpenAICompatibleProvider(config: {
  apiKey: string;
  endpoint: string;
  fetcher?: typeof fetch;
}): LlmProvider {
  const { apiKey, endpoint, fetcher = fetch } = config;
  if (!apiKey || !/^https:\/\//.test(endpoint)) {
    throw new Error("LLM provider requires a key and HTTPS endpoint");
  }
  return {
    async generate(request: LlmRequest): Promise<LlmResponse> {
      const controller = new AbortController();
      const abort = () => controller.abort();
      request.signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, request.timeoutMs);
      try {
        const response = await fetcher(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: request.model,
            messages: request.messages.map((message) =>
              message.role === "tool"
                ? {
                    role: "tool",
                    tool_call_id: message.toolCallId,
                    content: message.content,
                  }
                : message.role === "assistant" && message.toolCalls?.length
                  ? {
                      role: "assistant",
                      content: message.content || null,
                      tool_calls: message.toolCalls.map((call) => ({
                        id: call.id,
                        type: "function",
                        function: {
                          name: call.name,
                          arguments:
                            typeof call.arguments === "string"
                              ? call.arguments
                              : JSON.stringify(call.arguments),
                        },
                      })),
                    }
                  : { role: message.role, content: message.content },
            ),
            tools: request.tools.map((tool) => {
              // Some compatible services reject the JSON Schema "$schema" key.
              const parameters = z.toJSONSchema(tool.inputSchema);
              delete parameters.$schema;
              return {
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters,
                },
              };
            }),
            tool_choice: "auto",
          }),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("LLM provider unavailable");
        const data = responseSchema.parse(await response.json());
        const message = data.choices[0].message;
        return {
          text: message.content ?? "",
          toolCalls: (message.tool_calls ?? []).map((call) => ({
            id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          })),
          providerRequestId: data.id,
          usage: data.usage
            ? {
                inputTokens: data.usage.prompt_tokens,
                outputTokens: data.usage.completion_tokens,
              }
            : undefined,
        };
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener("abort", abort);
      }
    },
  };
}
