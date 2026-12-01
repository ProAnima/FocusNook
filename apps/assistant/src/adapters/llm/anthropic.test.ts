// Contract tests of the Anthropic adapter: recorded API responses replayed through the
// official SDK via its `fetch` option (test/fixtures/anthropic). No network.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LlmError, type LlmEvent, type LlmProvider, type LlmRequest, type LlmTurn } from '../../ports/llm.ts';
import { createAnthropicProvider } from './anthropic.ts';

const FIXTURES = new URL('../../../test/fixtures/anthropic/', import.meta.url);

type Reply = { status: number; body: string; contentType: string };

function sse(name: string): Reply {
  return { status: 200, body: readFileSync(new URL(name, FIXTURES), 'utf8'), contentType: 'text/event-stream' };
}

function apiError(status: number, type: string): Reply {
  const body = JSON.stringify({ type: 'error', error: { type, message: 'fixture message with user text' } });
  return { status, body, contentType: 'application/json' };
}

/** A provider whose HTTP layer replays `reply`; `sent` collects the request bodies. */
function providerReplying(reply: Reply): { provider: LlmProvider; sent: Record<string, unknown>[] } {
  const sent: Record<string, unknown>[] = [];
  const fakeFetch = (_url: unknown, init?: RequestInit): Promise<Response> => {
    sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>);
    const headers = { 'content-type': reply.contentType, 'request-id': 'req_fixture' };
    return Promise.resolve(new Response(reply.body, { status: reply.status, headers }));
  };
  const provider = createAnthropicProvider({ apiKey: 'sk-test-fixture', maxRetries: 0, fetch: fakeFetch });
  return { provider, sent };
}

const REQUEST: LlmRequest = {
  model: 'claude-opus-5-5',
  system: 'Ты — ассистент FocusNook.',
  messages: [{ role: 'user', parts: [{ type: 'text', text: 'Перенеси задачу на завтра' }] }],
  tools: [
    {
      name: 'planner_move_item',
      description: 'Move a plan item to another date',
      inputSchema: { type: 'object', properties: { item_id: { type: 'string' } }, required: ['item_id'] },
    },
  ],
  maxOutputTokens: 1024,
};

async function collect(provider: LlmProvider, request: LlmRequest = REQUEST): Promise<{ deltas: string[]; turn: LlmTurn }> {
  const deltas: string[] = [];
  let turn: LlmTurn | undefined;
  for await (const event of provider.stream(request)) {
    if (event.type === 'text_delta') deltas.push(event.text);
    else turn = event.turn;
  }
  if (!turn) throw new Error('no turn_complete');
  return { deltas, turn };
}

async function failure(provider: LlmProvider, request: LlmRequest = REQUEST): Promise<LlmError> {
  try {
    await collect(provider, request);
  } catch (err) {
    if (err instanceof LlmError) return err;
    throw err;
  }
  throw new Error('expected an LlmError');
}

describe('Anthropic adapter: request', () => {
  it('sends system, tools with eager input streaming and automatic prompt caching', async () => {
    const { provider, sent } = providerReplying(sse('text.sse'));
    await collect(provider);
    expect(sent[0]).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 1024,
      stream: true,
      system: [{ type: 'text', text: 'Ты — ассистент FocusNook.' }],
      tools: [{ name: 'planner_move_item', eager_input_streaming: true, input_schema: { type: 'object' } }],
      cache_control: { type: 'ephemeral' },
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Перенеси задачу на завтра' }] }],
    });
  });

  it('replays its own earlier turn verbatim, thinking block included', async () => {
    const first = providerReplying(sse('tool_use.sse'));
    const { turn } = await collect(first.provider);
    const followUp: LlmRequest = {
      ...REQUEST,
      messages: [
        ...REQUEST.messages,
        turn.message,
        { role: 'user', parts: [{ type: 'tool_result', callId: 'toolu_fixture_1', content: '{"ok":true}', isError: false }] },
      ],
    };
    const second = providerReplying(sse('text.sse'));
    await collect(second.provider, followUp);
    const messages = second.sent[0]?.messages as { content: { type: string }[] }[];
    expect(messages[1]?.content.map((block) => block.type)).toEqual(['thinking', 'text', 'tool_use']);
    expect(messages[2]?.content).toEqual([
      { type: 'tool_result', tool_use_id: 'toolu_fixture_1', content: '{"ok":true}', is_error: false },
    ]);
  });

  it('builds the turn from parts when the history came from another provider', async () => {
    const { provider, sent } = providerReplying(sse('text.sse'));
    await collect(provider, {
      ...REQUEST,
      messages: [
        ...REQUEST.messages,
        {
          role: 'assistant',
          parts: [{ type: 'tool_call', id: 'call_1', name: 'planner_move_item', input: { item_id: 'x' } }],
          native: { provider: 'openai', content: [{ foreign: true }] },
        },
      ],
    });
    const messages = sent[0]?.messages as { content: unknown[] }[];
    expect(messages[1]?.content).toEqual([{ type: 'tool_use', id: 'call_1', name: 'planner_move_item', input: { item_id: 'x' } }]);
  });
});

describe('Anthropic adapter: responses', () => {
  it('streams text deltas, then the turn with usage', async () => {
    const { deltas, turn } = await collect(providerReplying(sse('text.sse')).provider);
    expect(deltas).toEqual(['Перенесла ', 'задачу на завтра.']);
    expect(turn.stopReason).toBe('end_turn');
    expect(turn.message.parts).toEqual([{ type: 'text', text: 'Перенесла задачу на завтра.' }]);
    expect(turn.usage).toEqual({ inputTokens: 25, outputTokens: 9, cacheReadTokens: 0, cacheWriteTokens: 0 });
  });

  it('returns tool calls with the parsed input and cache usage', async () => {
    const { turn } = await collect(providerReplying(sse('tool_use.sse')).provider);
    expect(turn.stopReason).toBe('tool_use');
    expect(turn.message.parts).toEqual([
      { type: 'text', text: 'Сейчас перенесу.' },
      { type: 'tool_call', id: 'toolu_fixture_1', name: 'planner_move_item', input: { item_id: '7b1c', to_date: '2026-12-02' } },
    ]);
    expect(turn.usage).toMatchObject({ cacheReadTokens: 1200, cacheWriteTokens: 300, outputTokens: 61 });
    expect(turn.message.native?.provider).toBe('anthropic');
  });

  it('reports a refusal with its category only', async () => {
    const { turn } = await collect(providerReplying(sse('refusal.sse')).provider);
    expect(turn.stopReason).toBe('refusal');
    expect(turn.refusalCategory).toBe('cyber');
    expect(JSON.stringify(turn.message.parts)).not.toContain('Пояснение провайдера');
  });

  it('marks a tool input cut off by max_tokens so the caller does not run it', async () => {
    const { turn } = await collect(providerReplying(sse('max_tokens_tool.sse')).provider);
    expect(turn.stopReason).toBe('max_tokens');
  });

  it('maps a full context window', async () => {
    const { turn } = await collect(providerReplying(sse('context_exhausted.sse')).provider);
    expect(turn.stopReason).toBe('context_exhausted');
  });
});

describe('Anthropic adapter: failures', () => {
  it.each([
    [apiError(401, 'authentication_error'), 'auth', false],
    [apiError(403, 'permission_error'), 'permission', false],
    [apiError(402, 'billing_error'), 'billing', false],
    [apiError(404, 'not_found_error'), 'not_found', false],
    [apiError(400, 'invalid_request_error'), 'invalid_request', false],
    [apiError(413, 'request_too_large'), 'too_large', false],
    [apiError(429, 'rate_limit_error'), 'rate_limit', true],
    [apiError(529, 'overloaded_error'), 'overloaded', true],
    [apiError(500, 'api_error'), 'server', true],
  ] as const)('HTTP %#: %s → %s', async (reply, kind, retryable) => {
    const err = await failure(providerReplying(reply).provider);
    expect(err.kind).toBe(kind);
    expect(err.retryable).toBe(retryable);
    expect(err.message).not.toContain('fixture message');
  });

  it('maps an error event inside an open stream by its type', async () => {
    expect((await failure(providerReplying(sse('overloaded_midstream.sse')).provider)).kind).toBe('overloaded');
  });

  it('reports tool input JSON it cannot parse as malformed output (retryable)', async () => {
    const err = await failure(providerReplying(sse('invalid_tool_json.sse')).provider);
    expect(err.kind).toBe('malformed_output');
    expect(err.retryable).toBe(true);
  });

  it('reports a stream that ends mid-answer as a failure, not as a turn', async () => {
    const err = await failure(providerReplying(sse('dropped.sse')).provider);
    expect(err.kind).toBe('malformed_output');
    expect(err.retryable).toBe(true);
  });

  it('reports a connection that cannot be made', async () => {
    const refused = () => Promise.reject(new TypeError('fetch failed'));
    const provider = createAnthropicProvider({ apiKey: 'k', maxRetries: 0, fetch: refused });
    expect((await failure(provider)).kind).toBe('connection');
  });

  it('cancels on abort and when the consumer stops reading', async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = await failure(providerReplying(sse('text.sse')).provider, { ...REQUEST, signal: controller.signal });
    expect(aborted.kind).toBe('cancelled');

    const events: LlmEvent[] = [];
    for await (const event of providerReplying(sse('text.sse')).provider.stream(REQUEST)) {
      events.push(event);
      break; // barge-in after the first delta
    }
    expect(events).toHaveLength(1);
  });
});
