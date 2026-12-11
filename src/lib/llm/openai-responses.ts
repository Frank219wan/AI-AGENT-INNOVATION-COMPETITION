import { z } from "zod";
import type {
  LlmMessage,
  LlmProvider,
  LlmRequest,
  LlmResponse,
} from "./provider";

const responseSchema = z.object({
  id: z.string().optional(),
  status: z.string().optional(),
  output_text: z.string().optional(),
  output: z.array(z.unknown()),
  usage: z
    .object({ input_tokens: z.number(), output_tokens: z.number() })
    .optional(),
});

const functionCallSchema = z.object({
  type: z.literal("function_call"),
  call_id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.string(),
});

const textMessageSchema = z.object({
  type: z.literal("message"),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

/** Stateless OpenAI Responses adapter. Tool execution remains in the bounded runtime. */
export function createOpenAIResponsesProvider(config: {
  apiKey: string;
  fetcher?: typeof fetch;
}): LlmProvider {
  const { apiKey, fetcher = fetch } = config;
  if (!apiKey) throw new Error("OpenAI API key is required");
  return {
    async generate(request: LlmRequest): Promise<LlmResponse> {
      const controller = new AbortController();
      const abort = () => controller.abort();
      request.signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, request.timeoutMs);
      try {
        const response = await fetcher("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: request.model,
            input: request.messages.flatMap(toResponsesInput),
            store: false,
            parallel_tool_calls: false,
            tools: request.tools.map((tool) => {
              const parameters = z.toJSONSchema(tool.inputSchema);
              delete parameters.$schema;
              return {
                type: "function",
                name: tool.name,
                description: tool.description,
                strict: true,
                parameters,
              };
            }),
          }),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("LLM provider unavailable");
        const data = responseSchema.parse(await response.json());
        if (data.status && data.status !== "completed") {
          throw new Error("Incomplete LLM response");
        }
        const calls = data.output.flatMap((item) => {
          if (
            typeof item !== "object" ||
            item === null ||
            !("type" in item) ||
            item.type !== "function_call"
          )
            return [];
          const call = functionCallSchema.parse(item);
          return [
            { id: call.call_id, name: call.name, arguments: call.arguments },
          ];
        });
        const outputText = data.output
          .flatMap((item) => {
            const message = textMessageSchema.safeParse(item);
            return message.success
              ? message.data.content
                  .filter((part) => part.type === "output_text")
                  .map((part) => part.text ?? "")
              : [];
          })
          .join(" ")
          .trim();
        return {
          text: data.output_text?.trim() || outputText,
          toolCalls: calls,
          providerRequestId: data.id,
          usage: data.usage
            ? {
                inputTokens: data.usage.input_tokens,
                outputTokens: data.usage.output_tokens,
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

function toResponsesInput(message: LlmMessage): unknown[] {
  if (message.role === "tool") {
    if (!message.toolCallId) throw new Error("Missing tool call ID");
    return [
      {
        type: "function_call_output",
        call_id: message.toolCallId,
        output: message.content,
      },
    ];
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    return [
      ...(message.content
        ? [{ role: "assistant", content: message.content }]
        : []),
      ...message.toolCalls.map((call) => ({
        type: "function_call",
        call_id: call.id,
        name: call.name,
        arguments:
          typeof call.arguments === "string"
            ? call.arguments
            : JSON.stringify(call.arguments),
      })),
    ];
  }
  return [{ role: message.role, content: message.content }];
}
