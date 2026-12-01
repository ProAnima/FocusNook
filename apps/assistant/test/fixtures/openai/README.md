# OpenAI Responses API fixtures

Server-sent event streams of `POST /v1/responses` with `stream: true` and the JSON of
`GET /v1/models`, replayed through the official SDK by `src/adapters/llm/openai.test.ts`
(no network in tests).

Written by hand in the documented wire format, not captured from a live call: no API key
was available when AS-C2 was built. Replace them with recordings of real calls when AS-C7
runs live model checks, and keep the content free of real user data.

| File | Case |
|---|---|
| `text.sse` | streamed answer, `response.completed`, cached input tokens |
| `tool_call.sse` | encrypted reasoning item, then a function call streamed as fragments |
| `max_tokens.sse` | `response.incomplete` with `max_output_tokens`, a cut-off call |
| `refusal.sse` | a `refusal` content part |
| `failed_rate_limit.sse` | `response.failed` with `rate_limit_exceeded` |
| `failed_policy.sse` | `response.failed` with a policy code |
| `error_event.sse` | `error` event inside an open stream |
| `dropped.sse` | connection ends without a terminal event |
| `bad_tool_json.sse` | function call arguments that are not JSON |
| `models.json` | `GET /v1/models` |
