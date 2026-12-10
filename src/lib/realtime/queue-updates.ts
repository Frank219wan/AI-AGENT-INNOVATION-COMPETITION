import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { COMPETITION_RULES } from "../business-rules";

/**
 * Browser helper for B8 queue updates, shared by the student and staff pages.
 *
 * Realtime events are hints only. Each hint makes the page refetch its
 * authoritative HTTP state (GET /api/stations/current/queue, /api/tickets/me,
 * /api/tickets/{token} or /api/staff/queue). The channel carries only
 * { stationId, version, updatedAt } from public.station_realtime.
 *
 * Refetch triggers: first subscription, every version change, reconnect,
 * tab becoming visible, and a 10-second poll while the channel is down and the
 * tab is visible.
 */
export type RefetchReason =
  "subscribed" | "version" | "reconnected" | "visible" | "poll";

export interface QueueUpdatesOptions {
  /** Called whenever the page should refetch authoritative HTTP state. */
  refetch: (reason: RefetchReason) => void;
  /** Optional: connection state for a "live / reconnecting" indicator. */
  onConnectionChange?: (connected: boolean) => void;
  /** Testing seam; defaults to a Supabase client built from public env vars. */
  client?: Pick<SupabaseClient, "channel" | "removeChannel">;
  /** Testing seam; defaults to globalThis.document. */
  doc?: Pick<
    Document,
    "visibilityState" | "addEventListener" | "removeEventListener"
  >;
}

const POLL_MS = COMPETITION_RULES.queue.disconnectedPollSeconds * 1000;
let sharedClient: SupabaseClient | null = null;

function publicClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase public config missing");
  sharedClient ??= createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return sharedClient;
}

/** Starts listening. Returns a function that stops listening and polling. */
export function subscribeQueueUpdates(
  options: QueueUpdatesOptions,
): () => void {
  const client = options.client ?? publicClient();
  const doc = options.doc ?? globalThis.document;
  let connected = false;
  let everConnected = false;
  let lastVersion: number | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;

  const visible = () => !doc || doc.visibilityState === "visible";
  const stopPolling = () => {
    if (poll) clearInterval(poll);
    poll = null;
  };
  const startPolling = () => {
    if (poll) return;
    poll = setInterval(() => {
      if (!connected && visible()) options.refetch("poll");
    }, POLL_MS);
  };
  const setConnected = (next: boolean) => {
    if (next === connected) return;
    connected = next;
    options.onConnectionChange?.(next);
    if (next) stopPolling();
    else startPolling();
  };

  const channel = client
    .channel("public:station_realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "station_realtime" },
      (payload: { new?: Record<string, unknown> }) => {
        const version = payload.new?.version;
        if (typeof version === "number") {
          if (lastVersion !== null && version <= lastVersion) return;
          lastVersion = version;
        }
        options.refetch("version");
      },
    )
    .subscribe((status: string) => {
      if (status === "SUBSCRIBED") {
        setConnected(true);
        options.refetch(everConnected ? "reconnected" : "subscribed");
        everConnected = true;
      } else if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        setConnected(false);
      }
    });

  const onVisibility = () => {
    if (visible()) options.refetch("visible");
  };
  doc?.addEventListener("visibilitychange", onVisibility);
  // Poll until the first subscription succeeds.
  startPolling();

  return () => {
    stopPolling();
    doc?.removeEventListener("visibilitychange", onVisibility);
    void client.removeChannel(channel);
  };
}
