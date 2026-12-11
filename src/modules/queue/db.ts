import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  queueSummarySchema,
  ticketViewSchema,
  type QueueSummary,
  type TicketView,
} from "@/lib/contracts/queue";
import { RPC_SIGNATURES, type RpcArgs, type RpcName } from "./rpc-signatures";

let client: SupabaseClient | null = null;

function serverDb(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Database is not configured");
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Calls an RPC with exactly the parameter names locked in rpc-signatures.ts. */
export async function callRpc<N extends RpcName>(
  name: N,
  ...args: (typeof RPC_SIGNATURES)[N] extends readonly [] ? [] : [RpcArgs<N>]
): Promise<unknown> {
  const { data, error } = await serverDb().rpc(name, args[0]);
  if (error) throw new Error("Database call failed");
  return data;
}

const readRpc = callRpc;

export async function studentWriteRpc<
  N extends
    | "issue_ticket_atomic_hex"
    | "cancel_waiting_ticket_hex"
    | "cancel_browser_ticket_hex"
    | "issue_ticket_with_approval_hex",
>(name: N, args: RpcArgs<N>): Promise<unknown> {
  const { data, error } = await serverDb().rpc(name, args);
  if (error) throw new Error("Database write failed");
  return data;
}

/**
 * Verifies a Supabase Auth access token with the Auth server and returns the
 * user id. Staff membership and role are checked separately inside each RPC.
 */
export async function verifyAuthAccessToken(
  accessToken: string,
): Promise<string | null> {
  const { data, error } = await serverDb().auth.getUser(accessToken);
  if (error) {
    // 4xx: invalid or expired token. Anything else: Auth is unavailable.
    if (typeof error.status === "number" && error.status < 500) return null;
    throw new Error("Auth verification unavailable");
  }
  return data.user?.id ?? null;
}

export async function readQueueSummary(): Promise<QueueSummary | null> {
  const data = await readRpc("current_queue_summary");
  return data === null ? null : queueSummarySchema.parse(data);
}

export async function readStationHours(): Promise<unknown> {
  return readRpc("current_station_hours");
}

export async function recoverActiveTicket(
  browserDigestHex: string,
): Promise<TicketView | null> {
  const data = await readRpc("active_ticket_for_browser", {
    p_digest_hex: browserDigestHex,
  });
  return data === null ? null : ticketViewSchema.parse(data);
}

export interface TicketRecordForToken {
  stationId: string;
  keyVersion: string;
  tokenDigest: string;
  ticket: TicketView;
}

export async function readTicketRecordByDigest(
  tokenDigestHex: string,
): Promise<TicketRecordForToken | null> {
  const data = await readRpc("ticket_record_for_token", {
    p_digest_hex: tokenDigestHex,
  });
  if (data === null) return null;
  if (typeof data !== "object" || !data)
    throw new Error("Invalid database projection");
  const record = data as Record<string, unknown>;
  if (
    typeof record.stationId !== "string" ||
    typeof record.keyVersion !== "string" ||
    typeof record.tokenDigest !== "string"
  ) {
    throw new Error("Invalid database projection");
  }
  return {
    stationId: record.stationId,
    keyVersion: record.keyVersion,
    tokenDigest: record.tokenDigest,
    ticket: ticketViewSchema.parse(record.ticket),
  };
}

const agentChargeSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("OK") }),
  z.object({
    code: z.literal("RATE_LIMITED"),
    retryAfter: z.number().int().positive(),
  }),
  z.object({ code: z.literal("NOT_FOUND") }),
  z.object({ code: z.literal("VALIDATION_ERROR") }),
]);
export type AgentCharge = z.infer<typeof agentChargeSchema>;

/**
 * Counts one Personal Agent request in the database-clock minute bucket
 * (10 per browser per station per minute). Call before any LLM provider call.
 * The SQL parameter is bytea, so the digest is sent in PostgreSQL hex format.
 */
export async function chargeAgentRequest(
  stationId: string,
  browserDigestHex: string,
): Promise<AgentCharge> {
  if (!/^[0-9a-f]{64}$/.test(browserDigestHex)) {
    return { code: "VALIDATION_ERROR" };
  }
  const data = await callRpc("charge_agent_request", {
    p_station_id: stationId,
    p_browser_digest: `\\x${browserDigestHex}`,
  });
  return agentChargeSchema.parse(data);
}
