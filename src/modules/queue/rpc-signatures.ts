/**
 * PostgREST resolves an RPC by its exact parameter names. Every RPC the server
 * calls is listed here with its SQL parameter names; db.ts only accepts these
 * keys, a unit test checks each call site, and tests/integration/rpc-signatures.mjs
 * checks the names against pg_proc in a disposable database.
 */
export const RPC_SIGNATURES = {
  current_queue_summary: [],
  current_station_hours: [],
  active_ticket_for_browser: ["p_digest_hex"],
  ticket_record_for_token: ["p_digest_hex"],
  issue_ticket_atomic_hex: [
    "p_station_id",
    "p_browser_digest_hex",
    "p_idempotency_key",
    "p_fingerprint_hex",
    "p_ticket_id",
    "p_token_digest_hex",
    "p_key_version",
  ],
  cancel_waiting_ticket_hex: [
    "p_station_id",
    "p_token_digest_hex",
    "p_idempotency_key",
    "p_expected_version",
  ],
  cancel_browser_ticket_hex: [
    "p_browser_digest_hex",
    "p_idempotency_key",
    "p_expected_version",
  ],
  staff_queue_snapshot: ["p_auth_user_id"],
  staff_queue_action: [
    "p_auth_user_id",
    "p_action",
    "p_ticket_id",
    "p_expected_version",
    "p_idempotency_key",
  ],
  staff_set_issuance: [
    "p_auth_user_id",
    "p_paused",
    "p_reason",
    "p_expected_version",
  ],
  staff_set_hours: [
    "p_auth_user_id",
    "p_open_time",
    "p_close_time",
    "p_expected_version",
  ],
  staff_set_no_show_timeout: [
    "p_auth_user_id",
    "p_seconds",
    "p_expected_version",
  ],
  issue_ticket_with_approval_hex: [
    "p_station_id",
    "p_browser_digest_hex",
    "p_approval_id",
    "p_idempotency_key",
    "p_fingerprint_hex",
    "p_ticket_id",
    "p_token_digest_hex",
    "p_key_version",
  ],
  create_issue_approval_hex: ["p_station_id", "p_browser_digest_hex"],
  // Migration 002. p_browser_digest is bytea: pass "\\x" + 64 hex characters.
  charge_agent_request: ["p_station_id", "p_browser_digest"],
  create_announcement_approval: ["p_auth_user_id", "p_station_id", "p_text"],
  publish_announcement: [
    "p_auth_user_id",
    "p_approval_id",
    "p_text",
    "p_expected_version",
    "p_via_agent",
  ],
  // Migration 011: live announcement read and direct staff withdrawal.
  staff_current_announcement: ["p_auth_user_id"],
  staff_withdraw_announcement: ["p_auth_user_id", "p_announcement_id"],
} as const satisfies Record<string, readonly string[]>;

export type RpcName = keyof typeof RPC_SIGNATURES;
export type RpcValue = string | number | boolean | null;
export type RpcArgs<N extends RpcName> = {
  [K in (typeof RPC_SIGNATURES)[N][number]]: RpcValue;
};
