// LlmProvider on the official Anthropic SDK (the user's own key, ADR 0009).
import Anthropic from '@anthropic-ai/sdk';
import type { LlmEvent, LlmProvider, LlmRequest } from '../../ports/llm.ts';
import { ANTHROPIC_PROVIDER_ID, toLlmError, toMessageParams, toTurn } from './anthropicMapping.ts';

export type AnthropicProviderOptions = {
  readonly apiKey: string;
  /** Another Anthropic-compatible endpoint; default is the public API. */
  readonly baseURL?: string;
  /** SDK retries of 429/5xx/connection errors before the stream starts. */
  readonly maxRetries?: number;
  readonly timeoutMs?: number;
  /** Tests replay recorded HTTP responses through this (no network in CI). */
  readonly fetch?: typeof fetch;
};

export function createAnthropicProvider(options: AnthropicProviderOptions): LlmProvider {
  const client = new Anthropic({
    apiKey: options.apiKey,
    ...(options.baseURL === undefined ? {} : { baseURL: options.baseURL }),
    maxRetries: options.maxRetries ?? 2,
    timeout: options.timeoutMs ?? 120_000,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  return {
    id: ANTHROPIC_PROVIDER_ID,
    capabilities: { tools: true, promptCaching: true, reasoning: true },
    stream: (request) => streamTurn(client, request),
  };
}

async function* streamTurn(client: Anthropic, request: LlmRequest): AsyncGenerator<LlmEvent> {
  const stream = client.messages.stream(
    toMessageParams(request),
    request.signal === undefined ? {} : { signal: request.signal },
  );
  let completed = false;
  try {
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield { type: 'text_delta', text: event.delta.text };
      }
    }
    const message = await stream.finalMessage();
    completed = true;
    yield { type: 'turn_complete', turn: toTurn(message) };
  } catch (err) {
    throw toLlmError(err, request.signal);
  } finally {
    // The consumer stopped early (barge-in): do not keep paying for tokens nobody reads.
    if (!completed) stream.abort();
  }
}
