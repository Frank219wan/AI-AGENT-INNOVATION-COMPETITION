import "server-only";
import type { LlmProvider } from "./provider";
import { createOpenAIResponsesProvider } from "./openai-responses";

/** No default provider or model: an unset configuration keeps mock planning usable. */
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
  if (providerName !== "openai") {
    throw new Error("Unsupported LLM provider configuration");
  }
  return { provider: createOpenAIResponsesProvider({ apiKey }), model };
}
