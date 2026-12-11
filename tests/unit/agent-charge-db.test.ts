import { beforeEach, describe, expect, it, vi } from "vitest";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc }),
}));

const { chargeAgentRequest } = await import("../../src/modules/queue/db");
const stationId = "00000000-0000-4000-8000-000000000001";
const digest = "ab".repeat(32);

beforeEach(() => {
  rpc.mockReset();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
});

describe("chargeAgentRequest", () => {
  it("passes the locked parameter names and a PostgreSQL hex bytea", async () => {
    rpc.mockResolvedValue({ data: { code: "OK" }, error: null });
    expect(await chargeAgentRequest(stationId, digest)).toEqual({ code: "OK" });
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe("charge_agent_request");
    expect(Object.keys(args).sort()).toEqual(
      [...RPC_SIGNATURES.charge_agent_request].sort(),
    );
    expect(args).toEqual({
      p_station_id: stationId,
      p_browser_digest: `\\x${digest}`,
    });
  });

  it("parses RATE_LIMITED and rejects malformed results or digests", async () => {
    rpc.mockResolvedValue({
      data: { code: "RATE_LIMITED", retryAfter: 9 },
      error: null,
    });
    expect(await chargeAgentRequest(stationId, digest)).toEqual({
      code: "RATE_LIMITED",
      retryAfter: 9,
    });
    rpc.mockResolvedValue({ data: { code: "WHATEVER" }, error: null });
    await expect(chargeAgentRequest(stationId, digest)).rejects.toThrow();
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    await expect(chargeAgentRequest(stationId, digest)).rejects.toThrow();
    expect(await chargeAgentRequest(stationId, "zz")).toEqual({
      code: "VALIDATION_ERROR",
    });
  });
});
