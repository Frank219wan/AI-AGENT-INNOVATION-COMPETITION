import "server-only";
import type { LlmProvider } from "./provider";
import { createOpenAICompatibleProvider } from "./openai-compatible";
import { createOpenAIResponsesProvider } from "./openai-responses";

/**
 * No default provider or model: an unset configuration keeps mock planning usable.
 *
 * - `LLM_PROVIDER=openai`: OpenAI Responses API.
 * - `LLM_PROVIDER=openai-compatible`: any OpenAI Chat Completions compatible
 *   service; also needs `LLM_BASE_URL` (HTTPS, e.g. `https://host/v1`), and
 *   requests go to `${LLM_BASE_URL}/chat/completions`.
 */
export function configuredServerLlm(): {
  provider: LlmProvider;
  model: string;
} | null {
  const providerName = process.env.LLM_PROVIDER?.trim();
  const model = process.env.LLM_MODEL?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!providerName && !model && !apiKey) return null;
  if (!providerName || !model || !apiKey) {
    throw new Error("LLM provider configuration is incomplete");
  }
  if (providerName === "openai") {
    return { provider: createOpenAIResponsesProvider({ apiKey }), model };
  }
  if (providerName === "openai-compatible") {
    const baseUrl = process.env.LLM_BASE_URL?.trim().replace(/\/+$/, "");
    if (!baseUrl) throw new Error("LLM_BASE_URL is required");
    return {
      provider: createOpenAICompatibleProvider({
        apiKey,
        endpoint: `${baseUrl}/chat/completions`,
      }),
      model,
    };
  }
  throw new Error("Unsupported LLM provider configuration");
}
