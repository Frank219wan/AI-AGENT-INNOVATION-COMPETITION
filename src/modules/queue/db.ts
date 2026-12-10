import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  queueSummarySchema,
  ticketViewSchema,
  type QueueSummary,
  type TicketView,
} from "@/lib/contracts/queue";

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

async function readRpc(
  name: string,
  args?: Record<string, string>,
): Promise<unknown> {
  const { data, error } = await serverDb().rpc(name, args);
  if (error) throw new Error("Database read failed");
  return data;
}

export async function studentWriteRpc(
  name:
    | "issue_ticket_atomic_hex"
    | "cancel_waiting_ticket_hex"
    | "cancel_browser_ticket_hex",
  args: Record<string, string | number>,
): Promise<unknown> {
  const { data, error } = await serverDb().rpc(name, args);
  if (error) throw new Error("Database write failed");
  return data;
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
