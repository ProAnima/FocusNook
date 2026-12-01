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
