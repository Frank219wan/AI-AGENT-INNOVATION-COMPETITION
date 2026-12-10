import { describe, expect, it } from "vitest";
import {
  browserCredentialDigest,
  deriveTicketToken,
  issueRequestFingerprint,
  looksLikeTicketToken,
  newBrowserCredential,
  newTicketId,
  parseSigningKey,
  ticketTokenDigest,
  verifyTicketToken,
} from "../../src/modules/queue/token";
import {
  getOrCreateBrowserCredential,
  sameOriginWrite,
} from "../../src/modules/queue/browser-session";

const stationId = "00000000-0000-4000-8000-000000000001";
const key = Buffer.alloc(32, 7);

describe("private ticket tokens", () => {
  it("derives a deterministic token from random ticket identity and a versioned key", () => {
    const ticketId = newTicketId();
    const token = deriveTicketToken(stationId, ticketId, "v1", key);
    expect(looksLikeTicketToken(token)).toBe(true);
    expect(deriveTicketToken(stationId, ticketId, "v1", key)).toBe(token);
    expect(
      verifyTicketToken(
        token,
        stationId,
        ticketId,
        ticketTokenDigest(token),
        "v1",
        key,
      ),
    ).toBe(true);
    expect(
      verifyTicketToken(
        token,
        stationId,
        newTicketId(),
        ticketTokenDigest(token),
        "v1",
        key,
      ),
    ).toBe(false);
    expect(
      verifyTicketToken(
        token,
        stationId,
        ticketId,
        ticketTokenDigest(token),
        "v2",
        key,
      ),
    ).toBe(false);
    expect(
      verifyTicketToken(
        token,
        stationId,
        ticketId,
        ticketTokenDigest(token),
        "v1",
        Buffer.alloc(32, 8),
      ),
    ).toBe(false);
    const rotated = deriveTicketToken(
      stationId,
      ticketId,
      "v2",
      Buffer.alloc(32, 8),
    );
    expect(rotated).not.toBe(token);
    expect(
      verifyTicketToken(
        rotated,
        stationId,
        ticketId,
        ticketTokenDigest(rotated),
        "v2",
        Buffer.alloc(32, 8),
      ),
    ).toBe(true);
    expect(
      verifyTicketToken(
        token.slice(0, -1) + "!",
        stationId,
        ticketId,
        ticketTokenDigest(token),
        "v1",
        key,
      ),
    ).toBe(false);
  });

  it("rejects malformed key material and separates request fingerprints", () => {
    expect(parseSigningKey(key.toString("base64url"))).toEqual(key);
    expect(() => parseSigningKey("not-a-key")).toThrow();
    expect(issueRequestFingerprint(stationId)).not.toEqual(
      issueRequestFingerprint(newTicketId()),
    );
  });
});

describe("browser binding", () => {
  it("keeps an existing valid credential, generates a new random one only when absent, and stores only its digest", () => {
    const credential = newBrowserCredential();
    expect(browserCredentialDigest(credential)).toHaveLength(32);
    expect(browserCredentialDigest("invalid")).toBeNull();
    expect(getOrCreateBrowserCredential(credential)).toEqual({
      credential,
      created: false,
    });
    const fresh = getOrCreateBrowserCredential(undefined);
    expect(fresh.created).toBe(true);
    expect(fresh.credential).not.toBe(credential);
  });

  it("requires a matching Origin on cookie-backed writes", () => {
    const url = "https://example.test/api/tickets";
    expect(
      sameOriginWrite(
        new Request(url, {
          headers: {
            origin: "https://example.test",
            "sec-fetch-site": "same-origin",
          },
        }),
      ),
    ).toBe(true);
    expect(
      sameOriginWrite(
        new Request(url, { headers: { origin: "https://attacker.test" } }),
      ),
    ).toBe(false);
    expect(sameOriginWrite(new Request(url))).toBe(false);
  });
});
