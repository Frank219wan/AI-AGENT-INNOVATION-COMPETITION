import { execFileSync } from "node:child_process";
import {
  browserCredentialDigest,
  deriveTicketToken,
  issueRequestFingerprint,
  newBrowserCredential,
  newTicketId,
  ticketTokenDigest,
  verifyTicketToken,
} from "../../src/modules/queue/token.ts";

const container = process.argv[2];
if (!container)
  throw new Error("Disposable PostgreSQL container name required");

function sql(query) {
  return execFileSync(
    "docker",
    [
      "exec",
      container,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-Atc",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}

const stationId = "00000000-0000-4000-8000-000000000001";
const key = Buffer.alloc(32, 7); // Synthetic test key; never used outside this process.
const browserDigest = browserCredentialDigest(newBrowserCredential());
if (!browserDigest) throw new Error("Credential generation failed");
const ticketId = newTicketId();
const token = deriveTicketToken(stationId, ticketId, "v1", key);
const digest = ticketTokenDigest(token);
const fingerprint = issueRequestFingerprint(stationId);
const idempotencyKey = "integration-token-roundtrip-1";
const issue = JSON.parse(
  sql(
    `select private.issue_ticket_at('${stationId}',decode('${browserDigest.toString("hex")}','hex'),'${idempotencyKey}',decode('${fingerprint.toString("hex")}','hex'),'${ticketId}',decode('${digest.toString("hex")}','hex'),'v1','2030-12-15 06:00:00+00')`,
  ),
);
if (
  issue.code !== "OK" ||
  issue.replay !== false ||
  issue.ticketId !== ticketId
) {
  throw new Error("Local SQL issuance failed");
}
const record = JSON.parse(
  sql(`select public.ticket_record_for_token('${digest.toString("hex")}')`),
);
if (
  record.ticket.id !== ticketId ||
  !verifyTicketToken(
    token,
    record.stationId,
    record.ticket.id,
    Buffer.from(record.tokenDigest, "hex"),
    record.keyVersion,
    key,
  )
) {
  throw new Error("Token digest lookup or HMAC verification failed");
}
const replay = JSON.parse(
  sql(
    `select private.issue_ticket_at('${stationId}',decode('${browserDigest.toString("hex")}','hex'),'${idempotencyKey}',decode('${fingerprint.toString("hex")}','hex'),'${newTicketId()}',decode(repeat('ff',32),'hex'),'v1','2030-12-15 06:00:00+00')`,
  ),
);
const recoveredToken = deriveTicketToken(
  stationId,
  replay.ticketId,
  replay.keyVersion,
  key,
);
if (
  replay.code !== "OK" ||
  replay.replay !== true ||
  replay.ticketId !== ticketId ||
  replay.tokenDigest !== digest.toString("hex") ||
  recoveredToken !== token
) {
  throw new Error("Interrupted-response token replay failed");
}
if (sql(`select public.ticket_record_for_token('${"00".repeat(32)}')`) !== "") {
  throw new Error("Unknown private token digest was found");
}
console.log(
  "PASS real token digest lookup and interrupted-response rederivation",
);
