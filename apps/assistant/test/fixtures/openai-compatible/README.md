# Chat Completions fixtures (OpenAI-compatible endpoints)

Server-sent event streams of `POST /chat/completions` with `stream: true` and
`stream_options.include_usage`, as OpenRouter and other compatible servers send them,
replayed through the official OpenAI SDK by `src/adapters/llm/openaiCompatible.test.ts`.

Written by hand in the documented wire format, not captured from a live call (no key was
available for AS-C2). Replace them with recordings when AS-C7 runs live checks.

| File | Case |
|---|---|
| `text.sse` | streamed answer, `stop`, usage chunk with cached tokens |
| `tool_calls.sse` | two tool calls, arguments split across chunks |
| `length.sse` | `finish_reason: length` with a tool call |
| `content_filter.sse` | `finish_reason: content_filter` |
| `truncated.sse` | stream ends without `finish_reason` |
| `error_in_stream.sse` | OpenRouter-style `{"error": {"code": 502}}` chunk mid-stream |
| `bad_tool_json.sse` | tool arguments that are not JSON |

## Recorded live (`live/`)

Captured from DeepSeek with `apps/assistant/evals/record.ts` on 2026-12-01 (AS-C7): response
bodies only, no request headers. The content is the test prompt and the model's answer.

| File | Case |
|---|---|
| `live/deepseek-flash-text.sse` | `deepseek-flash`, short answer; `reasoning_content` deltas before the text |
| `live/deepseek-flash-tool-call.sse` | `deepseek-flash`, reasoning, then one `plan_items_move` call |
