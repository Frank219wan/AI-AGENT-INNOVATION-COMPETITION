import { z } from "zod";
import {
  personalConsultationSchema,
  personalConsultRequestSchema,
} from "../../lib/contracts/agents";
import { apiErrorSchema } from "../../lib/contracts/common";

const envelope = z.object({ data: personalConsultationSchema });

export class PersonalConsultError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "PersonalConsultError";
  }
}

/** Browser adapter for structured, ephemeral planning inputs. */
export function createHttpPersonalConsultClient(
  options: { fetcher?: typeof fetch; baseUrl?: string } = {},
) {
  const fetcher = options.fetcher ?? fetch;
  const address = (path: string) =>
    options.baseUrl ? new URL(path, options.baseUrl).toString() : path;
  return {
    async consult(input: z.input<typeof personalConsultRequestSchema>) {
      const body = personalConsultRequestSchema.parse(input);
      const session = await fetcher(address("/api/browser-session"), {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!session.ok) {
        throw new PersonalConsultError(
          "UPSTREAM_UNAVAILABLE",
          session.status,
          "Browser session unavailable",
        );
      }
      const response = await fetcher(address("/api/agent/consult"), {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const parsed = apiErrorSchema.safeParse(
          await response.json().catch(() => null),
        );
        throw new PersonalConsultError(
          parsed.success ? parsed.data.error.code : "UPSTREAM_UNAVAILABLE",
          response.status,
          parsed.success
            ? parsed.data.error.message
            : "Personal Agent consultation unavailable",
          Number(response.headers.get("retry-after")) || undefined,
        );
      }
      return envelope.parse(await response.json()).data;
    },
  };
}
