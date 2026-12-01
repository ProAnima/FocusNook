// Contract tests of the OpenAI-compatible adapter (Chat Completions, as OpenRouter and
// self-hosted servers speak it): recorded streams replayed through the official SDK.
import { describe, expect, it } from 'vitest';
import { collectTurn, llmFailure, MOVE_ITEM_TOOL } from '../../../test/support/llm.ts';
import { jsonReply, replaying, sseReply, type Reply } from '../../../test/support/replay.ts';
import type { LlmRequest } from '../../ports/llm.ts';
import { createOpenAiCompatibleProvider } from './openaiCompatible.ts';

const KEY = 'sk-or-v1-fixture-key-0123456789abcdef';
const BASE = 'https://openrouter.ai/api/v1';

const REQUEST: LlmRequest = {
  model: 'openai/gpt-5.1',
  system: 'Ты — ассистент FocusNook.',
  messages: [{ role: 'user', parts: [{ type: 'text', text: 'Перенеси задачу на завтра' }] }],
  tools: [MOVE_ITEM_TOOL],
  maxOutputTokens: 512,
};

function provider(...replies: Reply[]) {
  const replay = replaying(...replies);
  return { replay, provider: createOpenAiCompatibleProvider({ apiKey: KEY, baseURL: BASE, maxRetries: 0, fetch: replay.fetch }) };
}

describe('OpenAI-compatible adapter: request', () => {
  it('posts chat completions to the user’s base URL with usage in the stream', async () => {
    const { replay, provider: llm } = provider(sseReply('openai-compatible/text.sse'));
    await collectTurn(llm, REQUEST);
    expect(replay.urls[0]).toBe(`${BASE}/chat/completions`);
    expect(replay.sent[0]).toMatchObject({
      model: 'openai/gpt-5.1',
      messages: [
        { role: 'system', content: 'Ты — ассистент FocusNook.' },
        { role: 'user', content: 'Перенеси задачу на завтра' },
      ],
      tools: [{ type: 'function', function: { name: 'planner_move_item', parameters: { type: 'object' } } }],
      max_tokens: 512,
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it('sends earlier turns as assistant tool calls and tool messages', async () => {
    const { replay, provider: llm } = provider(sseReply('openai-compatible/text.sse'));
    await collectTurn(llm, {
      ...REQUEST,
      tools: [],
      messages: [
        ...REQUEST.messages,
        { role: 'assistant', parts: [{ type: 'tool_call', id: 'call_a', name: 'planner_move_item', input: { item_id: 'a1' } }] },
        { role: 'user', parts: [{ type: 'tool_result', callId: 'call_a', content: 'not found', isError: true }] },
      ],
    });
    const sent = replay.sent[0] ?? {};
    expect(sent['tools']).toBeUndefined();
    expect((sent['messages'] as unknown[]).slice(2)).toEqual([
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'planner_move_item', arguments: '{"item_id":"a1"}' } }],
      },
      { role: 'tool', tool_call_id: 'call_a', content: '[tool error] not found' },
    ]);
  });
});

describe('OpenAI-compatible adapter: responses', () => {
  it('streams text and reports disjoint token counts', async () => {
    const { deltas, turn } = await collectTurn(provider(sseReply('openai-compatible/text.sse')).provider, REQUEST);
    expect(deltas).toEqual(['Перенёс ', 'на завтра.']);
    expect(turn).toMatchObject({
      stopReason: 'end_turn',
      message: { parts: [{ type: 'text', text: 'Перенёс на завтра.' }] },
      usage: { inputTokens: 300, outputTokens: 20, cacheReadTokens: 600, cacheWriteTokens: 0 },
    });
  });

  it('assembles tool calls streamed in fragments, in index order', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai-compatible/tool_calls.sse')).provider, REQUEST);
    expect(turn.stopReason).toBe('tool_use');
    expect(turn.message.parts).toEqual([
      { type: 'tool_call', id: 'call_a', name: 'planner_move_item', input: { item_id: 'a1' } },
      { type: 'tool_call', id: 'call_b', name: 'planner_create_reminder', input: { at: '09:00' } },
    ]);
  });

  it('length is max_tokens even with a tool call; content_filter is a refusal', async () => {
    expect((await collectTurn(provider(sseReply('openai-compatible/length.sse')).provider, REQUEST)).turn.stopReason).toBe('max_tokens');
    const { turn } = await collectTurn(provider(sseReply('openai-compatible/content_filter.sse')).provider, REQUEST);
    expect(turn).toMatchObject({ stopReason: 'refusal', refusalCategory: null });
  });

  it('broken streams are typed errors', async () => {
    const cases: [string, string][] = [
      ['openai-compatible/truncated.sse', 'malformed_output'],
      ['openai-compatible/bad_tool_json.sse', 'malformed_output'],
      ['openai-compatible/error_in_stream.sse', 'server'],
    ];
    for (const [file, kind] of cases) {
      const err = await llmFailure(collectTurn(provider(sseReply(file)).provider, REQUEST));
      expect({ file, kind: err.kind }).toEqual({ file, kind });
    }
  });

  it('OpenRouter statuses: 402 is billing, 503 is overloaded; no provider text kept', async () => {
    for (const [status, kind] of [[402, 'billing'], [503, 'overloaded'], [401, 'auth']] as const) {
      const reply = jsonReply(status, { error: { code: status, message: `fixture message with ${KEY}` } });
      const err = await llmFailure(collectTurn(provider(reply).provider, REQUEST));
      expect(err.kind).toBe(kind);
      expect(err.message).not.toContain(KEY);
    }
  });
});

describe('OpenAI-compatible adapter: streams recorded live from DeepSeek (AS-C7)', () => {
  it('a text answer: deltas make the text, reasoning_content stays out of it', async () => {
    const { deltas, turn } = await collectTurn(provider(sseReply('openai-compatible/live/deepseek-flash-text.sse')).provider, REQUEST);
    const text = deltas.join('');
    expect(text.trim().length).toBeGreaterThan(0);
    expect(turn.stopReason).toBe('end_turn');
    expect(turn.message.parts).toEqual([{ type: 'text', text }]);
    expect(turn.usage.inputTokens + turn.usage.cacheReadTokens).toBeGreaterThan(0);
    expect(turn.usage.outputTokens).toBeGreaterThan(0);
  });

  it('a tool call after reasoning: one plan_items_move with the requested input', async () => {
    const { turn } = await collectTurn(provider(sseReply('openai-compatible/live/deepseek-flash-tool-call.sse')).provider, REQUEST);
    expect(turn.stopReason).toBe('tool_use');
    const calls = turn.message.parts.filter((part) => part.type === 'tool_call');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: 'plan_items_move', input: { itemId: 'item-1', planDate: '2026-12-02' } });
  });
});
