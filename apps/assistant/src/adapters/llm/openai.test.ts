// Contract tests of the OpenAI adapter (Responses API): recorded responses replayed
// through the official SDK via its `fetch` option (test/fixtures/openai). No network.
import { describe, expect, it } from 'vitest';
import { collectTurn, llmFailure, MOVE_ITEM_TOOL } from '../../../test/support/llm.ts';
import { fixture, jsonReply, replaying, sseReply, type Reply } from '../../../test/support/replay.ts';
import type { LlmRequest } from '../../ports/llm.ts';
import { createOpenAiProvider, listOpenAiModels } from './openai.ts';

const KEY = 'sk-proj-fixture-key-0123456789abcdef';

const REQUEST: LlmRequest = {
  model: 'gpt-5.1',
  system: 'Ты — ассистент FocusNook.',
  messages: [{ role: 'user', parts: [{ type: 'text', text: 'Перенеси задачу на завтра' }] }],
  tools: [MOVE_ITEM_TOOL],
  maxOutputTokens: 1024,
};

function provider(...replies: Reply[]) {
  const replay = replaying(...replies);
  return { replay, provider: createOpenAiProvider({ apiKey: KEY, maxRetries: 0, fetch: replay.fetch }) };
}

function apiError(status: number, code: string | null, type = 'invalid_request_error'): Reply {
  return jsonReply(status, { error: { message: `fixture message with user text and ${KEY}`, type, code, param: null } });
}

describe('OpenAI adapter: request', () => {
  it('is stateless: store false, encrypted reasoning included, instructions and tools sent', async () => {
    const { replay, provider: llm } = provider(sseReply('openai/text.sse'));
    await collectTurn(llm, REQUEST);
    expect(replay.urls[0]).toBe('https://api.openai.com/v1/responses');
    expect(replay.headers[0]?.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(replay.sent[0]).toMatchObject({
      model: 'gpt-5.1',
      instructions: 'Ты — ассистент FocusNook.',
      input: [{ role: 'user', content: [{ type: 'input_text', text: 'Перенеси задачу на завтра' }] }],
      tools: [{ type: 'function', name: 'planner_move_item', strict: false, parameters: { type: 'object' } }],
      max_output_tokens: 1024,
      store: false,
      include: ['reasoning.encrypted_content'],
      stream: true,
    });
  });

  it('replays its own output verbatim, reasoning included, then the tool result', async () => {
    const { provider: first } = provider(sseReply('openai/tool_call.sse'));
    const { turn } = await collectTurn(first, REQUEST);
    const { replay, provider: llm } = provider(sseReply('openai/text.sse'));
    await collectTurn(llm, {
      ...REQUEST,
      messages: [
        ...REQUEST.messages,
        turn.message,
        { role: 'user', parts: [{ type: 'tool_result', callId: 'call_fixture', content: '{"ok":true}', isError: false }] },
      ],
    });
    const input = replay.sent[0]?.['input'] as unknown[];
    expect(input.slice(1)).toEqual([
      { id: 'rs_fixture', type: 'reasoning', summary: [], encrypted_content: 'gAAAAB-opaque-reasoning-blob' },
      expect.objectContaining({ type: 'function_call', call_id: 'call_fixture', name: 'planner_move_item' }),
      { type: 'function_call_output', call_id: 'call_fixture', output: '{"ok":true}' },
    ]);
  });

  it('sends another provider’s turn as neutral items and marks failed tool output', async () => {
    const { replay, provider: llm } = provider(sseReply('openai/text.sse'));
    await collectTurn(llm, {
      ...REQUEST,
      messages: [
        ...REQUEST.messages,
        {
          role: 'assistant',
          parts: [{ type: 'text', text: 'Сейчас.' }, { type: 'tool_call', id: 'toolu_1', name: 'planner_move_item', input: { item_id: 'a1' } }],
          native: { provider: 'anthropic', content: [{ type: 'thinking', thinking: '…', signature: 'sig' }] },
        },
        { role: 'user', parts: [{ type: 'tool_result', callId: 'toolu_1', content: 'not found', isError: true }] },
      ],
    });
    expect((replay.sent[0]?.['input'] as unknown[]).slice(1)).toEqual([
      { role: 'assistant', content: 'Сейчас.' },
      { type: 'function_call', call_id: 'toolu_1', name: 'planner_move_item', arguments: '{"item_id":"a1"}' },
      { type: 'function_call_output', call_id: 'toolu_1', output: '[tool error] not found' },
    ]);
  });
});

describe('OpenAI adapter: responses', () => {
  it('streams text and reports disjoint token counts', async () => {
    const { deltas, turn } = await collectTurn(provider(sseReply('openai/text.sse')).provider, REQUEST);
    expect(deltas).toEqual(['Перенёс ', 'на завтра.']);
    expect(turn.stopReason).toBe('end_turn');
    expect(turn.message.parts).toEqual([{ type: 'text', text: 'Перенёс на завтра.' }]);
    expect(turn.usage).toEqual({ inputTokens: 50, outputTokens: 12, cacheReadTokens: 1000, cacheWriteTokens: 150 });
  });

  it('returns a tool call with parsed input and keeps the native output', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai/tool_call.sse')).provider, REQUEST);
    expect(turn.stopReason).toBe('tool_use');
    expect(turn.message.parts).toEqual([
      { type: 'tool_call', id: 'call_fixture', name: 'planner_move_item', input: { item_id: 'a1', date: '2026-12-02' } },
    ]);
    expect(turn.message.native?.provider).toBe('openai');
  });

  it('max_output_tokens: the cut-off call is reported with stop reason max_tokens', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai/max_tokens.sse')).provider, REQUEST);
    expect(turn.stopReason).toBe('max_tokens');
  });

  it('a refusal part: stop reason refusal, the provider’s prose is not kept', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai/refusal.sse')).provider, REQUEST);
    expect(turn).toMatchObject({ stopReason: 'refusal', refusalCategory: null, message: { parts: [] } });
  });

  it('a failed response with a policy code is a refusal with that category', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai/failed_policy.sse')).provider, REQUEST);
    expect(turn).toMatchObject({ stopReason: 'refusal', refusalCategory: 'bio_policy' });
  });

  it('maps failed responses, stream errors and broken streams to typed errors', async () => {
    const cases: [string, string, boolean][] = [
      ['openai/failed_rate_limit.sse', 'rate_limit', true],
      ['openai/error_event.sse', 'server', true],
      ['openai/dropped.sse', 'malformed_output', true],
      ['openai/bad_tool_json.sse', 'malformed_output', true],
    ];
    for (const [file, kind, retryable] of cases) {
      const err = await llmFailure(collectTurn(provider(sseReply(file)).provider, REQUEST));
      expect({ file, kind: err.kind, retryable: err.retryable }).toEqual({ file, kind, retryable });
    }
  });
});

describe('OpenAI adapter: errors carry no provider text', () => {
  it.each([
    [401, 'invalid_api_key', 'auth'],
    [403, null, 'permission'],
    [404, 'model_not_found', 'not_found'],
    [429, 'insufficient_quota', 'billing'],
    [429, 'rate_limit_exceeded', 'rate_limit'],
    [400, 'context_length_exceeded', 'too_large'],
    [400, null, 'invalid_request'],
    [500, null, 'server'],
    [503, null, 'overloaded'],
  ] as const)('HTTP %i %s → %s', async (status, code, kind) => {
    const err = await llmFailure(collectTurn(provider(apiError(status, code)).provider, REQUEST));
    expect(err.kind).toBe(kind);
    expect(err.status).toBe(status);
    expect(JSON.stringify({ message: err.message, stack: err.stack })).not.toContain(KEY);
    expect(err.message).not.toContain('fixture message');
  });
});

describe('OpenAI adapter: cancellation', () => {
  it('stopping the iteration aborts the HTTP request', async () => {
    const { replay, provider: llm } = provider(sseReply('openai/text.sse'));
    for await (const event of llm.stream(REQUEST)) if (event.type === 'text_delta') break;
    expect(replay.signals[0]?.aborted).toBe(true);
  });

  it('an aborted signal ends the stream with cancelled', async () => {
    const controller = new AbortController();
    const llm = provider(sseReply('openai/text.sse')).provider;
    const err = await llmFailure(
      (async () => {
        for await (const event of llm.stream({ ...REQUEST, signal: controller.signal })) {
          if (event.type === 'text_delta') controller.abort();
        }
      })(),
    );
    expect(err.kind).toBe('cancelled');
  });
});

describe('OpenAI adapter: key check', () => {
  it('lists the models the key can use', async () => {
    const replay = replaying({ status: 200, body: fixture('openai/models.json'), contentType: 'application/json' });
    expect(await listOpenAiModels({ apiKey: KEY, fetch: replay.fetch })).toEqual(['gpt-5.1', 'gpt-5.1-mini']);
    expect(replay.urls[0]).toBe('https://api.openai.com/v1/models');
  });

  it('a rejected key is auth, without retries', async () => {
    const replay = replaying(apiError(401, 'invalid_api_key'));
    const err = await llmFailure(listOpenAiModels({ apiKey: KEY, fetch: replay.fetch }));
    expect(err.kind).toBe('auth');
    expect(replay.urls).toHaveLength(1);
  });
});
