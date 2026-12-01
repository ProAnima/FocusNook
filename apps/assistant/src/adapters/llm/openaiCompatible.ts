// LlmProvider for OpenAI-compatible endpoints the user names (OpenRouter, their own
// server), on the official OpenAI SDK with Chat Completions. The endpoint is typed in by
// the user, so every request goes through the SSRF guard (src/adapters/net/guardedFetch.ts);
// src/adapters/llm/providers.ts wires it in.
import type OpenAI from 'openai';
import type { Stream } from 'openai/streaming';
import { LlmError, type LlmEvent, type LlmProvider, type LlmRequest } from '../../ports/llm.ts';
import { ChatTurnBuilder, OPENAI_COMPATIBLE_PROVIDER_ID, toChatParams } from './chatCompletionsMapping.ts';
import { listOpenAiModels, openAiClient, type OpenAiClientOptions } from './openai.ts';
import { toLlmErrorFromOpenAi } from './openaiErrors.ts';

export type OpenAiCompatibleOptions = OpenAiClientOptions & { readonly baseURL: string; readonly fetch: typeof fetch };

export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): LlmProvider {
  const client = openAiClient(options);
  return {
    id: OPENAI_COMPATIBLE_PROVIDER_ID,
    // Tool calling depends on the model behind the endpoint: certification (AS-C7) says which work.
    capabilities: { tools: true, promptCaching: false, reasoning: false },
    stream: (request) => streamTurn(client, request),
  };
}

async function* streamTurn(client: OpenAI, request: LlmRequest): AsyncGenerator<LlmEvent> {
  const options = request.signal === undefined ? {} : { signal: request.signal };
  let stream: Stream<OpenAI.Chat.ChatCompletionChunk> | undefined;
  let completed = false;
  try {
    stream = await client.chat.completions.create(toChatParams(request), options);
    const builder = new ChatTurnBuilder();
    for await (const chunk of stream) {
      const text = builder.add(chunk);
      if (text !== undefined) yield { type: 'text_delta', text };
    }
    if (!builder.finished) {
      // A stream without finish_reason was cut off (or aborted: the SDK then ends quietly).
      throw request.signal?.aborted ? new LlmError('cancelled') : new LlmError('malformed_output');
    }
    const turn = builder.build();
    completed = true;
    yield { type: 'turn_complete', turn };
  } catch (err) {
    throw toLlmErrorFromOpenAi(err, request.signal);
  } finally {
    if (!completed) stream?.controller.abort();
  }
}

/** GET /models. Some servers answer it without checking the key (OpenRouter): then the first call reports `auth`. */
export function listOpenAiCompatibleModels(options: OpenAiCompatibleOptions, signal?: AbortSignal): Promise<string[]> {
  return listOpenAiModels(options, signal);
}
