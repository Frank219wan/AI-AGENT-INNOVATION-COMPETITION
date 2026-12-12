/** Shared guards for cookie-backed JSON write routes. */

// Issue and cancel bodies are tiny ({ stationId } / { expectedVersion }).
export const MAX_WRITE_BODY_BYTES = 1024;
// Visible ASCII only: keys are stored and compared server-side, never logged.
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{16,128}$/;

export function readIdempotencyKey(request: Request): string | null {
  const key = request.headers.get("idempotency-key");
  return key && IDEMPOTENCY_KEY_PATTERN.test(key) ? key : null;
}

export function isJsonContentType(request: Request): boolean {
  return (
    request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() === "application/json"
  );
}

/** Read a small JSON body; rejects oversize or malformed input. */
export async function readSmallJson(
  request: Request,
  maxBytes = MAX_WRITE_BODY_BYTES,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length > maxBytes) {
      return { ok: false };
    }
  }
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return { ok: false };
    }
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
