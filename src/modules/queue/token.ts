import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

const TOKEN_DOMAIN = Buffer.from("ParcelFlowAI:private-ticket:v1", "utf8");
const TOKEN_PATTERN = /^pt1\.(v[1-9][0-9]*)\.([A-Za-z0-9_-]{43})$/;
const BROWSER_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function uuidBytes(value: string): Buffer {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new Error("Invalid UUID");
  }
  return Buffer.from(value.replaceAll("-", ""), "hex");
}

export function newTicketId(): string {
  return randomUUID();
}

export function newBrowserCredential(): string {
  return randomBytes(32).toString("base64url");
}

export function browserCredentialDigest(credential: string): Buffer | null {
  if (!BROWSER_PATTERN.test(credential)) return null;
  const bytes = Buffer.from(credential, "base64url");
  if (bytes.length !== 32 || bytes.toString("base64url") !== credential)
    return null;
  return createHash("sha256").update(bytes).digest();
}

export function parseSigningKey(encoded: string): Buffer {
  const key = Buffer.from(encoded, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== encoded) {
    throw new Error("Invalid ticket signing key configuration");
  }
  return key;
}

export function activeSigningKey(): { version: string; key: Buffer } {
  const version = process.env.TICKET_TOKEN_ACTIVE_KEY_VERSION;
  if (!version || !/^v[1-9][0-9]*$/.test(version)) {
    throw new Error("Ticket signing key version is not configured");
  }
  const envName = `TICKET_TOKEN_HMAC_KEY_${version.toUpperCase()}`;
  const encoded = process.env[envName];
  if (!encoded) throw new Error("Ticket signing key is not configured");
  return { version, key: parseSigningKey(encoded) };
}

export function signingKeyForVersion(version: string): Buffer | null {
  if (!/^v[1-9][0-9]*$/.test(version)) return null;
  const encoded = process.env[`TICKET_TOKEN_HMAC_KEY_${version.toUpperCase()}`];
  return encoded ? parseSigningKey(encoded) : null;
}

export function deriveTicketToken(
  stationId: string,
  ticketId: string,
  version: string,
  key: Buffer,
): string {
  if (!/^v[1-9][0-9]*$/.test(version) || key.length !== 32) {
    throw new Error("Invalid token derivation input");
  }
  const versionBytes = Buffer.from(version, "utf8");
  const message = Buffer.concat([
    Buffer.from([TOKEN_DOMAIN.length]),
    TOKEN_DOMAIN,
    Buffer.from([versionBytes.length]),
    versionBytes,
    uuidBytes(stationId),
    uuidBytes(ticketId),
  ]);
  const mac = createHmac("sha256", key).update(message).digest("base64url");
  return `pt1.${version}.${mac}`;
}

export function ticketTokenDigest(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export function verifyTicketToken(
  token: string,
  stationId: string,
  ticketId: string,
  storedDigest: Buffer,
  storedVersion: string,
  key: Buffer | null,
): boolean {
  const parsed = TOKEN_PATTERN.exec(token);
  if (
    !parsed ||
    parsed[1] !== storedVersion ||
    !key ||
    storedDigest.length !== 32
  ) {
    return false;
  }
  const mac = Buffer.from(parsed[2], "base64url");
  if (mac.length !== 32 || mac.toString("base64url") !== parsed[2])
    return false;
  const expected = deriveTicketToken(stationId, ticketId, storedVersion, key);
  const expectedMac = Buffer.from(expected.split(".")[2], "base64url");
  const derivedDigest = ticketTokenDigest(expected);
  return (
    timingSafeEqual(mac, expectedMac) &&
    timingSafeEqual(storedDigest, derivedDigest) &&
    timingSafeEqual(storedDigest, ticketTokenDigest(token))
  );
}

export function issueRequestFingerprint(stationId: string): Buffer {
  uuidBytes(stationId);
  return createHash("sha256")
    .update("ParcelFlowAI:issue:v1\0POST\0/api/tickets\0", "utf8")
    .update(stationId.toLowerCase(), "ascii")
    .digest();
}

export function looksLikeTicketToken(value: string): boolean {
  const parsed = TOKEN_PATTERN.exec(value);
  if (!parsed) return false;
  const mac = Buffer.from(parsed[2], "base64url");
  return mac.length === 32 && mac.toString("base64url") === parsed[2];
}
