import { describe, expect, it } from "vitest";
import { newBrowserCredential } from "../../src/modules/queue/token";
import { validateIssueRequest } from "../../src/modules/queue/issue-request";

const stationId = "00000000-0000-4000-8000-000000000001";
const credential = newBrowserCredential();
const key = "synthetic-retry-key-0001";

function issueRequest(
  options: {
    origin?: string;
    idempotencyKey?: string;
    contentType?: string;
    body?: string;
  } = {},
): Request {
  return new Request("https://example.test/api/tickets", {
    method: "POST",
    headers: {
      origin: options.origin ?? "https://example.test",
      "idempotency-key": options.idempotencyKey ?? key,
      "content-type": options.contentType ?? "application/json",
    },
    body: options.body ?? JSON.stringify({ stationId }),
  });
}

describe("ticket issue request preparation", () => {
  it("binds a valid same-origin request to the cookie digest and canonical payload", async () => {
    const result = await validateIssueRequest(issueRequest(), credential);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.stationId).toBe(stationId);
    expect(result.value.idempotencyKey).toBe(key);
    expect(result.value.browserDigestHex).toMatch(/^[0-9a-f]{64}$/);
    expect(result.value.requestFingerprintHex).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(result)).not.toContain(credential);
  });

  it("rejects cross-origin and missing browser sessions before parsing the body", async () => {
    const crossOrigin = await validateIssueRequest(
      issueRequest({ origin: "https://attacker.test" }),
      credential,
    );
    expect(crossOrigin).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", status: 403 },
    });
    const noCookie = await validateIssueRequest(issueRequest(), undefined);
    expect(noCookie).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED", status: 401 },
    });
  });

  it("rejects missing retry keys, malformed JSON and credential fields in the body", async () => {
    const shortKey = await validateIssueRequest(
      issueRequest({ idempotencyKey: "short" }),
      credential,
    );
    expect(shortKey).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", status: 400 },
    });
    const malformed = await validateIssueRequest(
      issueRequest({ body: "{" }),
      credential,
    );
    expect(malformed).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", status: 400 },
    });
    const forgedCredential = await validateIssueRequest(
      issueRequest({ body: JSON.stringify({ stationId, credential }) }),
      credential,
    );
    expect(forgedCredential).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", status: 400 },
    });
  });
});
