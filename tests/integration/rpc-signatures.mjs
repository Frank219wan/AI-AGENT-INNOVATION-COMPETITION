// Checks that every RPC the server calls exists with the exact parameter names
// PostgREST will match. Usage: node --experimental-strip-types rpc-signatures.mjs <container>
import { execFileSync } from "node:child_process";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures.ts";

const container = process.argv[2];
if (!container)
  throw new Error("Disposable PostgreSQL container name required");

let failures = 0;
for (const [name, expected] of Object.entries(RPC_SIGNATURES)) {
  const [count, names] = execFileSync(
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
      `select count(*) || '|' || coalesce(string_agg(
         coalesce(array_to_string(proargnames, ','), ''), ';'), '')
       from pg_proc where pronamespace = 'public'::regnamespace and proname = '${name}'`,
    ],
    { encoding: "utf8" },
  )
    .trim()
    .split("|");
  const want = expected.join(",");
  if (count !== "1" || names !== want) {
    console.error(
      `FAIL rpc ${name}: database has ${count} [${names}], server sends [${want}]`,
    );
    failures += 1;
  }
}
if (failures > 0) process.exit(1);
console.log(
  `PASS ${Object.keys(RPC_SIGNATURES).length} RPC parameter-name signatures`,
);
