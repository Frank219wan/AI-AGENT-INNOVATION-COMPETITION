import assert from "node:assert/strict";
import { z } from "zod";

const stationId = "00000000-0000-4000-8000-000000000001";
const stationArgs = z.strictObject({ stationId: z.literal(stationId) });
const tools = {
  get_queue_status: {
    schema: stationArgs,
    result: {
      stationId,
      waitingCount: 5,
      currentlyCalled: "A018",
      asOf: "2026-12-09T07:00:00Z",
    },
  },
  get_station_hours: {
    schema: stationArgs,
    result: {
      stationId,
      timezone: "Asia/Kuala_Lumpur",
      open: "14:00",
      close: "17:00",
    },
  },
};

const definition = (name) => ({
  type: "function",
  name,
  description: `Read synthetic ${name === "get_queue_status" ? "queue status" : "station hours"}.`,
  strict: true,
  parameters: {
    type: "object",
    properties: { stationId: { type: "string", enum: [stationId] } },
    required: ["stationId"],
    additionalProperties: false,
  },
});

const call = (name, id) => ({
  type: "function_call",
  call_id: id,
  name,
  arguments: JSON.stringify({ stationId }),
});
const message = (text) => ({
  type: "message",
  content: [{ type: "output_text", text }],
});
const response = (...output) => ({ output });

function textOf(result) {
  return (
    result.output_text ||
    result.output
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .filter((item) => item.type === "output_text")
      .map((item) => item.text)
      .join(" ")
  );
}

function executeReadOnlyTool(item) {
  const tool = tools[item.name];
  if (!tool || item.type !== "function_call" || !item.call_id) {
    throw new Error("INVALID_TOOL_CALL");
  }
  let args;
  try {
    args = JSON.parse(item.arguments);
  } catch {
    throw new Error("INVALID_TOOL_ARGUMENTS");
  }
  if (!tool.schema.safeParse(args).success)
    throw new Error("INVALID_TOOL_ARGUMENTS");
  return {
    type: "function_call_output",
    call_id: item.call_id,
    output: JSON.stringify(tool.result),
  };
}

function mockTransport(outputs) {
  let index = 0;
  return async () => {
    assert.ok(index < outputs.length, "unexpected extra provider request");
    return outputs[index++];
  };
}

async function request(transport, input, names = [], toolChoice) {
  const body = {
    model: process.env.LLM_MODEL || "offline-fixture",
    input,
    store: false,
    parallel_tool_calls: false,
    ...(names.length
      ? { tools: names.map(definition), tool_choice: toolChoice }
      : {}),
  };
  return transport(body);
}

async function basic(transport) {
  const result = await request(transport, [
    { role: "user", content: "Reply with a short synthetic greeting." },
  ]);
  assert.ok(textOf(result).trim(), "empty model response");
}

async function oneTool(transport) {
  const input = [
    {
      role: "user",
      content: `Call get_queue_status for station ${stationId}, then summarize the synthetic result.`,
    },
  ];
  const first = await request(
    transport,
    input,
    ["get_queue_status"],
    "required",
  );
  const calls = first.output.filter((item) => item.type === "function_call");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "get_queue_status");
  input.push(...first.output, executeReadOnlyTool(calls[0]));
  const second = await request(transport, input, ["get_queue_status"], "none");
  assert.ok(textOf(second).trim(), "missing tool-result round trip");
  assert.ok(input.some((item) => item.type === "function_call_output"));
}

async function sequentialTools(transport) {
  const input = [
    {
      role: "user",
      content: `Use the synthetic queue and station hours for ${stationId}. Call each read-only tool in sequence.`,
    },
  ];
  for (const [name, id] of [
    ["get_queue_status", 1],
    ["get_station_hours", 2],
  ]) {
    const result = await request(transport, input, [name], "required");
    const calls = result.output.filter((item) => item.type === "function_call");
    assert.equal(calls.length, 1, `tool step ${id}`);
    assert.equal(calls[0].name, name);
    input.push(...result.output, executeReadOnlyTool(calls[0]));
  }
  assert.equal(
    input.filter((item) => item.type === "function_call_output").length,
    2,
  );
  const final = await request(
    transport,
    input,
    ["get_queue_status", "get_station_hours"],
    "none",
  );
  assert.ok(
    textOf(final).trim(),
    "missing final response after sequential calls",
  );
}

function localValidation() {
  assert.throws(
    () =>
      executeReadOnlyTool({
        ...call("get_queue_status", "bad"),
        arguments: '{"stationId":"wrong"}',
      }),
    /INVALID_TOOL_ARGUMENTS/,
  );
  assert.throws(
    () =>
      executeReadOnlyTool({
        ...call("get_queue_status", "bad"),
        arguments:
          '{"stationId":"00000000-0000-4000-8000-000000000001","approval":{}}',
      }),
    /INVALID_TOOL_ARGUMENTS/,
  );
}

function classifyError(error) {
  if (
    [
      "PAID_API_AUTHORIZATION_REQUIRED",
      "LIVE_FLAG_REQUIRED",
      "OPENAI_ENVIRONMENT_INCOMPLETE",
      "UNKNOWN_ARGUMENT",
    ].includes(error?.message)
  )
    return "CONFIGURATION_ERROR";
  if (
    error?.name === "TimeoutError" ||
    error?.name === "AbortError" ||
    error?.message === "UPSTREAM_TIMEOUT"
  )
    return "UPSTREAM_TIMEOUT";
  if (String(error?.message || "").startsWith("UPSTREAM_HTTP_"))
    return "UPSTREAM_HTTP_ERROR";
  return "UPSTREAM_NETWORK_ERROR";
}

async function localFailureHandling() {
  assert.equal(
    classifyError(new DOMException("timed out", "TimeoutError")),
    "UPSTREAM_TIMEOUT",
  );
  assert.equal(
    classifyError(new Error("UPSTREAM_HTTP_503")),
    "UPSTREAM_HTTP_ERROR",
  );
  try {
    await basic(async () => {
      throw new Error("network unavailable");
    });
  } catch (error) {
    assert.equal(classifyError(error), "UPSTREAM_NETWORK_ERROR");
    return;
  }
  throw new Error("error path did not throw");
}

async function liveTransport(body) {
  let result;
  try {
    result = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new Error(classifyError(error));
  }
  if (!result.ok) throw new Error(`UPSTREAM_HTTP_${result.status}`);
  return result.json();
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const live = args.has("--live");
  if (
    [...args].some((arg) => !["--live", "--authorize-paid-api"].includes(arg))
  )
    throw new Error("UNKNOWN_ARGUMENT");
  if (live && !args.has("--authorize-paid-api"))
    throw new Error("PAID_API_AUTHORIZATION_REQUIRED");
  if (!live && args.has("--authorize-paid-api"))
    throw new Error("LIVE_FLAG_REQUIRED");
  if (
    live &&
    (process.env.LLM_PROVIDER !== "openai" ||
      !process.env.LLM_MODEL ||
      !process.env.LLM_API_KEY)
  ) {
    throw new Error("OPENAI_ENVIRONMENT_INCOMPLETE");
  }
  const mode = live ? "LIVE" : "OFFLINE";
  await basic(
    live
      ? liveTransport
      : mockTransport([response(message("Synthetic greeting"))]),
  );
  console.log(`${mode} PASS basic connectivity${live ? "" : " simulation"}`);
  await oneTool(
    live
      ? liveTransport
      : mockTransport([
          response(call("get_queue_status", "call_1")),
          response(message("Synthetic queue summary")),
        ]),
  );
  console.log(`${mode} PASS structured tool call and result round trip`);
  await sequentialTools(
    live
      ? liveTransport
      : mockTransport([
          response(call("get_queue_status", "call_2")),
          response(call("get_station_hours", "call_3")),
          response(message("Synthetic plan")),
        ]),
  );
  console.log(`${mode} PASS two sequential tool calls`);
  localValidation();
  console.log("LOCAL PASS invalid argument rejection");
  await localFailureHandling();
  console.log(
    "LOCAL PASS timeout and upstream error classification simulation",
  );
}

main().catch((error) => {
  console.error(
    `SMOKE FAIL ${classifyError(error)} (${error?.message === "PAID_API_AUTHORIZATION_REQUIRED" ? "paid API authorization required" : "see documented preconditions or provider status"})`,
  );
  process.exitCode = 1;
});
