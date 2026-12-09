# LLM provider smoke-test preparation

**Status:** an independently runnable, synthetic, read-only harness is in `scripts/llm-smoke.mjs`. Offline simulation is safe to run without credentials. Live model compatibility has not been established until a paid, authorized run passes. The script uses the OpenAI Responses API only when `LLM_PROVIDER=openai`; additional providers need their own adapters and smoke tests. This follows the [official OpenAI function-calling flow](https://developers.openai.com/api/docs/guides/function-calling): declare strict function tools, inspect `function_call` items, validate arguments locally, return `function_call_output` by `call_id`, then continue the response.

## Run modes

```bash
pnpm smoke:llm
```

The default offline mode uses a scripted provider fixture and no network or credentials. It checks the harness's basic response handling, one structured read-only tool call, two sequential tool calls, argument rejection, tool-result round trip, and simulated timeout/upstream error classification. Passing offline mode is not evidence that a real model supports the tools.

After a team member supplies credentials in untracked `.env.local` **and** obtains explicit approval for paid API use, run:

```bash
node --env-file=.env.local scripts/llm-smoke.mjs --live --authorize-paid-api
```

The live path requires `LLM_PROVIDER=openai`, a selected `LLM_MODEL`, and `LLM_API_KEY`; it sends only synthetic station data to the fixed OpenAI Responses endpoint. The script refuses `--live` without the separate authorization flag. Do not paste keys into commands, issues, PRs, CI logs, screenshots, or chat. A live run makes several billable model requests. Keep the model/provider configurable; `gpt-4.1-mini` is only the current candidate from Business Rules v1.0, pending actual availability and tool-calling results.

## Evidence to record

| Check                  | What a pass proves                                                                | What it does not prove                                                  |
| ---------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Basic response         | Chosen model returns a non-empty response                                         | Queue or Agent correctness                                              |
| One structured call    | Model emits `get_queue_status` arguments accepted by local Zod validation         | Any write tool safety                                                   |
| Sequential calls       | Model emits queue then hours calls in separate continuations                      | Autonomous tool selection; the smoke harness forces each read-only step |
| Tool-result round trip | Model receives a synthetic function result and returns text                       | Correct live Supabase data                                              |
| Invalid arguments      | Local dispatcher rejects malformed/extra fields                                   | Provider will never emit invalid arguments                              |
| Timeout/upstream error | Local simulation classifies errors; a real HTTP error is classified if one occurs | Actual provider outage behavior without observing one                   |

Record model ID, provider, date, command, pass/fail for each check, request count, and any observed HTTP status or timeout without raw prompts, keys, tokens, or full provider responses. The harness deliberately offers no ticket issuance, announcement publication, database access, or other write tool. The production Agent runtime is M2's work, coordinated with M5's Operations Agent, and must enforce the six-tool-call and 30-second total limits independently.
