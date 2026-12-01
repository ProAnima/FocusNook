# Anthropic Messages API stream fixtures

Server-sent event streams of `POST /v1/messages` with `stream: true`, replayed through the
official SDK by `src/adapters/llm/anthropic.test.ts` (no network in tests).

They are written by hand in the documented wire format (event names, block types, deltas,
`stop_details`), not captured from a live call: no API key was available when AS-C1 was
built. Replace them with recordings of real calls when AS-C7 runs live model checks, and
keep the content free of real user data.

| File | Case |
|---|---|
| `text.sse` | plain streamed answer, `end_turn` |
| `tool_use.sse` | thinking block with signature, text, tool call streamed as JSON fragments; cache usage |
| `refusal.sse` | `stop_reason: refusal` with `stop_details` |
| `max_tokens_tool.sse` | tool input cut off by `max_tokens` |
| `invalid_tool_json.sse` | tool input the SDK cannot parse |
| `dropped.sse` | connection ends mid-answer |
| `overloaded_midstream.sse` | `error` event inside an open stream |
| `context_exhausted.sse` | `model_context_window_exceeded` |
