import "server-only";
import { verifyAuthAccessToken } from "./db";

// Supabase access tokens are JWTs: three base64url segments.
const BEARER_PATTERN =
  /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

export type StaffAuthResult =
  | { ok: true; authUserId: string }
  | { ok: false; code: "UNAUTHENTICATED"; status: 401; message: string };

/**
 * Staff routes take the Supabase Auth access token in the Authorization header.
 * Browsers never attach it automatically, so these routes are not exposed to
 * cross-site request forgery the way cookie-backed routes are. Active
 * membership and role are re-checked by each RPC in the write transaction.
 * Throws when the Auth server is unavailable (callers map to 503).
 */
export async function authenticateStaffRequest(
  request: Request,
): Promise<StaffAuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const match = BEARER_PATTERN.exec(header);
  const userId =
    match && match[1].length <= 8192
      ? await verifyAuthAccessToken(match[1])
      : null;
  return userId
    ? { ok: true, authUserId: userId }
    : {
        ok: false,
        code: "UNAUTHENTICATED",
        status: 401,
        message: "Staff sign-in required",
      };
}
