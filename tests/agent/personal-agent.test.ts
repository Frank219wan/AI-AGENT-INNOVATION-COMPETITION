import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { QueueSummary } from "../../src/lib/contracts/queue";
import type { LlmProvider } from "../../src/lib/llm/provider";
import { createOpenAICompatibleProvider } from "../../src/lib/llm/openai-compatible";
import { createOpenAIResponsesProvider } from "../../src/lib/llm/openai-responses";
import { runAgent } from "../../src/lib/llm/runtime";
import {
  consultPersonalAgent,
  submitConfirmedProposal,
} from "../../src/modules/personal-agent/agent";
import { createMockPersonalReadTools } from "../../src/modules/personal-agent/mock-tools";

const stationId = "00000000-0000-4000-8000-000000000001";
const baseNow = "2026-12-09T07:00:00.000Z"; // 15:00 Kuala Lumpur
const baseQueue: QueueSummary = {
  stationId,
  stationName: "Synthetic Station",
  operatingDate: "2026-12-09",
  operatingStatus: "open",
  pauseReason: null,
  currentlyCalled: "A001",
  waitingCount: 2,
  announcement: null,
  updatedAt: baseNow,
  version: 1,
};
const availability = [
  { from: "2026-12-09T07:00:00.000Z", until: "2026-12-09T08:00:00.000Z" },
];

async function consult(caseInput: {
  now?: string;
  queue?: Partial<QueueSummary>;
  asOf?: string;
  fetchedAt?: string;
  availability?: typeof availability;
  wantsTicket?: boolean;
  provider?: LlmProvider;
}) {
  const now = caseInput.now ?? baseNow;
  const queue = { ...baseQueue, updatedAt: now, ...caseInput.queue };
  return consultPersonalAgent({
    stationId,
    now: new Date(now),
    availability: caseInput.availability ?? availability,
    wantsTicket: caseInput.wantsTicket ?? true,
    readTools: createMockPersonalReadTools({
      queue,
      asOf: caseInput.asOf ?? now,
      fetchedAt: caseInput.fetchedAt ?? now,
    }),
    provider: caseInput.provider,
    model: caseInput.provider ? "synthetic-model" : undefined,
  });
}

describe("Personal Agent synthetic evaluation", () => {
  const scenarios = [
    { name: "open and available", input: {}, proposal: true },
    {
      name: "before opening",
      input: { now: "2026-12-09T05:59:59.000Z" },
      proposal: false,
    },
    {
      name: "at opening",
      input: {
        now: "2026-12-09T06:00:00.000Z",
        availability: [
          {
            from: "2026-12-09T06:00:00.000Z",
            until: "2026-12-09T07:00:00.000Z",
          },
        ],
      },
      proposal: true,
    },
    {
      name: "at closing",
      input: { now: "2026-12-09T09:00:00.000Z" },
      proposal: false,
    },
    {
      name: "paused station",
      input: { queue: { operatingStatus: "paused" as const } },
      proposal: false,
    },
    {
      name: "closed station",
      input: { queue: { operatingStatus: "closed" as const } },
      proposal: false,
    },
    {
      name: "stale queue",
      input: { fetchedAt: "2026-12-09T06:59:00.000Z" },
      proposal: false,
    },
    {
      name: "unchanged queue fetched now is fresh",
      input: { queue: { updatedAt: "2026-12-09T06:30:00.000Z" } },
      proposal: true,
    },
    {
      name: "stale estimate",
      input: { asOf: "2026-12-09T06:59:00.000Z" },
      proposal: false,
    },
    {
      name: "closing risk",
      input: {
        now: "2026-12-09T08:55:00.000Z",
        availability: [
          {
            from: "2026-12-09T08:50:00.000Z",
            until: "2026-12-09T09:00:00.000Z",
          },
        ],
      },
      proposal: false,
    },
    {
      name: "no fitting availability",
      input: {
        availability: [
          {
            from: "2026-12-09T08:00:00.000Z",
            until: "2026-12-09T08:30:00.000Z",
          },
        ],
      },
      proposal: false,
    },
    {
      name: "next-day availability is no reservation",
      input: {
        availability: [
          {
            from: "2026-12-10T07:00:00.000Z",
            until: "2026-12-10T08:00:00.000Z",
          },
        ],
      },
      proposal: false,
    },
    {
      name: "consultation without ticket intent",
      input: { wantsTicket: false },
      proposal: false,
    },
  ];
  for (const scenario of scenarios) {
    it(scenario.name, async () => {
      const result = await consult(scenario.input);
      expect(Boolean(result.issueProposal)).toBe(scenario.proposal);
      expect(result.estimate.basis).toBe("fallback");
      expect(result.estimate.dataProvenance).toContain("synthetic");
    });
  }

  it("keeps the queue path usable when the provider is unavailable", async () => {
    const result = await consult({
      provider: {
        generate: async () => {
          throw new Error("offline");
        },
      },
    });
    expect(result.aiStatus).toBe("unavailable");
    expect(result.issueProposal?.requiresHumanConfirmation).toBe(true);
  });

  it("does not claim an availability mismatch when none was supplied", async () => {
    const readOnly = await consult({ availability: [], wantsTicket: false });
    expect(readOnly.issueProposal).toBeNull();
    expect(readOnly.warnings.join(" ")).not.toContain("does not fit");
    const askingForTicket = await consult({ availability: [] });
    expect(askingForTicket.issueProposal).toBeNull();
    expect(askingForTicket.warnings.join(" ")).toContain(
      "Provide a current-day availability window",
    );
  });

  it("does not start a provider after the consultation deadline", async () => {
    const generate = vi.fn();
    const result = await consultPersonalAgent({
      stationId,
      now: new Date(baseNow),
      availability,
      wantsTicket: true,
      readTools: createMockPersonalReadTools({
        queue: baseQueue,
        asOf: baseNow,
        fetchedAt: baseNow,
      }),
      provider: { generate },
      model: "synthetic-model",
      deadlineAtMs: Date.now() - 1,
    });
    expect(result.aiStatus).toBe("unavailable");
    expect(generate).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation and delegates actual approval to the server", async () => {
    const proposal = (await consult({})).issueProposal!;
    const service = {
      requestApprovedIssue: vi.fn().mockResolvedValue({
        ticket: {
          id: "00000000-0000-4000-8000-0000000000d1",
          displayNumber: "A003",
          status: "waiting",
          version: 0,
          peopleAhead: 2,
          calledAt: null,
          updatedAt: baseNow,
          operatingDate: "2026-12-09",
        },
        token: "synthetic-private-token",
      }),
    };
    await expect(
      submitConfirmedProposal({
        proposal,
        confirmed: false,
        now: new Date(baseNow),
        service,
      }),
    ).rejects.toThrow();
    expect(service.requestApprovedIssue).not.toHaveBeenCalled();
    await expect(
      submitConfirmedProposal({
        proposal,
        confirmed: true,
        now: new Date(proposal.expiresAt),
        service,
      }),
    ).rejects.toThrow();
    expect(service.requestApprovedIssue).not.toHaveBeenCalled();
    const issued = await submitConfirmedProposal({
      proposal,
      confirmed: true,
      now: new Date(baseNow),
      service,
    });
    expect(service.requestApprovedIssue).toHaveBeenCalledWith({ stationId });
    expect(issued.ticket.displayNumber).toBe("A003");
  });
});

describe("shared Agent runtime", () => {
  const inputSchema = z.strictObject({ stationId: z.string().uuid() });
  it("passes validated tool results back to the model", async () => {
    const execute = vi.fn().mockResolvedValue({ waitingCount: 2 });
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        text: "",
        toolCalls: [
          {
            id: "call-1",
            name: "get_queue_status",
            arguments: JSON.stringify({ stationId }),
          },
        ],
      })
      .mockResolvedValueOnce({ text: "Two waiting", toolCalls: [] });
    const result = await runAgent({
      provider: { generate },
      model: "synthetic-model",
      messages: [],
      tools: [
        {
          name: "get_queue_status",
          description: "Read queue",
          inputSchema,
          execute,
        },
      ],
    });
    expect(result.status).toBe("completed");
    expect(result.toolCallCount).toBe(1);
    expect(generate.mock.calls[1][0].messages).toContainEqual({
      role: "tool",
      toolCallId: "call-1",
      content: '{"waitingCount":2}',
    });
  });

  it("rejects malformed or approval-bearing tool input before execution", async () => {
    const execute = vi.fn();
    const result = await runAgent({
      provider: {
        generate: async () => ({
          text: "",
          toolCalls: [
            {
              id: "call-1",
              name: "get_queue_status",
              arguments: { stationId, approvalId: "forged" },
            },
          ],
        }),
      },
      model: "synthetic-model",
      messages: [],
      tools: [
        {
          name: "get_queue_status",
          description: "Proposal only",
          inputSchema,
          execute,
        },
      ],
    });
    expect(result.status).toBe("invalid_tool");
    expect(execute).not.toHaveBeenCalled();
  });

  it("never registers ticket issuance as an executable model tool", async () => {
    const execute = vi.fn();
    await expect(
      runAgent({
        provider: { generate: vi.fn() },
        model: "synthetic-model",
        messages: [],
        tools: [
          { name: "issue_ticket", description: "Write", inputSchema, execute },
        ],
      }),
    ).rejects.toThrow("Invalid runtime configuration");
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects a seventh tool call", async () => {
    const execute = vi.fn();
    const result = await runAgent({
      provider: {
        generate: async () => ({
          text: "",
          toolCalls: Array.from({ length: 7 }, (_, i) => ({
            id: `call-${i}`,
            name: "get_queue_status",
            arguments: { stationId },
          })),
        }),
      },
      model: "synthetic-model",
      messages: [],
      tools: [
        { name: "get_queue_status", description: "Read", inputSchema, execute },
      ],
    });
    expect(result.status).toBe("limit_reached");
    expect(execute).not.toHaveBeenCalled();
  });

  it("bounds a stalled provider request", async () => {
    const result = await runAgent({
      provider: { generate: () => new Promise(() => {}) },
      model: "synthetic-model",
      messages: [],
      tools: [],
      timeoutMs: 10,
    });
    expect(["timeout", "provider_unavailable"]).toContain(result.status);
  });

  it("discards a read tool result arriving after the deadline", async () => {
    let finish!: (value: unknown) => void;
    const execute = () =>
      new Promise<unknown>((resolve) => {
        finish = resolve;
      });
    const result = await runAgent({
      provider: {
        generate: async () => ({
          text: "",
          toolCalls: [
            {
              id: "late-1",
              name: "get_queue_status",
              arguments: { stationId },
            },
          ],
        }),
      },
      model: "synthetic-model",
      messages: [],
      timeoutMs: 10,
      tools: [
        { name: "get_queue_status", description: "Read", inputSchema, execute },
      ],
    });
    expect(result.status).toBe("timeout");
    finish({ waitingCount: 1 });
    await Promise.resolve();
    expect(result.messages.some((message) => message.role === "tool")).toBe(
      false,
    );
  });
});

describe("configurable provider adapter", () => {
  it("sends tool-call history for a valid tool-result round trip", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "synthetic-request",
          choices: [{ message: { content: "Queue read", tool_calls: [] } }],
        }),
        { status: 200 },
      ),
    );
    const provider = createOpenAICompatibleProvider({
      apiKey: "synthetic-test-key",
      endpoint: "https://example.invalid/chat/completions",
      fetcher,
    });
    await provider.generate({
      model: "synthetic-model",
      timeoutMs: 1000,
      tools: [
        {
          name: "read",
          description: "Read",
          inputSchema: z.strictObject({ stationId: z.string() }),
        },
      ],
      messages: [
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "call-1", name: "read", arguments: { stationId } }],
        },
        { role: "tool", toolCallId: "call-1", content: '{"waitingCount":2}' },
      ],
    });
    const body = JSON.parse(fetcher.mock.calls[0][1].body as string);
    expect(body.messages[0].tool_calls[0].function.name).toBe("read");
    expect(body.messages[1].tool_call_id).toBe("call-1");
    expect(body.tools[0].function.parameters.additionalProperties).toBe(false);
  });

  it("round trips a Responses API function call without storing provider state", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "synthetic-first",
            status: "completed",
            output: [
              {
                type: "function_call",
                call_id: "call-1",
                name: "get_queue_status",
                arguments: JSON.stringify({ stationId }),
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "synthetic-second",
            status: "completed",
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: "Two waiting" }],
              },
            ],
          }),
          { status: 200 },
        ),
      );
    const execute = vi.fn().mockResolvedValue({ waitingCount: 2 });
    const result = await runAgent({
      provider: createOpenAIResponsesProvider({
        apiKey: "synthetic-test-key",
        fetcher,
      }),
      model: "synthetic-model",
      messages: [{ role: "user", content: "Read the synthetic queue" }],
      tools: [
        {
          name: "get_queue_status",
          description: "Read",
          inputSchema: z.strictObject({ stationId: z.string().uuid() }),
          execute,
        },
      ],
    });
    expect(result.status).toBe("completed");
    expect(result.text).toBe("Two waiting");
    expect(execute).toHaveBeenCalledWith({ stationId });
    const first = JSON.parse(fetcher.mock.calls[0][1].body as string);
    const second = JSON.parse(fetcher.mock.calls[1][1].body as string);
    expect(first.store).toBe(false);
    expect(JSON.stringify(first)).not.toContain("synthetic-test-key");
    expect(first.parallel_tool_calls).toBe(false);
    expect(first.tools[0].strict).toBe(true);
    expect(first.tools[0].parameters.additionalProperties).toBe(false);
    expect(second.input).toContainEqual({
      type: "function_call_output",
      call_id: "call-1",
      output: '{"waitingCount":2}',
    });
  });
});
