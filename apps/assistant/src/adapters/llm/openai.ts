// LlmProvider on the official OpenAI SDK, Responses API (the user's own key, ADR 0009).
import OpenAI from 'openai';
import type { Stream } from 'openai/streaming';
import { LlmError, type LlmEvent, type LlmProvider, type LlmRequest } from '../../ports/llm.ts';
import { toLlmErrorFromOpenAi } from './openaiErrors.ts';
import { failedResponse, OPENAI_PROVIDER_ID, toResponseParams, toTurn } from './openaiResponsesMapping.ts';

export type OpenAiClientOptions = {
  readonly apiKey: string;
  readonly baseURL?: string;
  /** SDK retries of 429/5xx/connection errors before the stream starts. */
  readonly maxRetries?: number;
  readonly timeoutMs?: number;
  /** Tests replay recorded HTTP responses through this; OpenAI-compatible endpoints pass the SSRF guard. */
  readonly fetch?: typeof fetch;
};

export function openAiClient(options: OpenAiClientOptions): OpenAI {
  return new OpenAI({
    apiKey: options.apiKey,
    // Explicit: never OPENAI_BASE_URL from the environment.
    baseURL: options.baseURL ?? 'https://api.openai.com/v1',
    maxRetries: options.maxRetries ?? 2,
    timeout: options.timeoutMs ?? 120_000,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    // The SDK's own logger may print response fragments: our logger is the only one.
    logLevel: 'off',
    // Not read from the environment: the key is the tenant's, never the operator's.
    organization: null,
    project: null,
  });
}

export function createOpenAiProvider(options: OpenAiClientOptions): LlmProvider {
  const client = openAiClient(options);
  return {
    id: OPENAI_PROVIDER_ID,
    capabilities: { tools: true, promptCaching: true, reasoning: true },
    stream: (request) => streamTurn(client, request),
  };
}

async function* streamTurn(client: OpenAI, request: LlmRequest): AsyncGenerator<LlmEvent> {
  const options = request.signal === undefined ? {} : { signal: request.signal };
  let stream: Stream<OpenAI.Responses.ResponseStreamEvent> | undefined;
  let completed = false;
  try {
    stream = await client.responses.create(toResponseParams(request), options);
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') {
        yield { type: 'text_delta', text: event.delta };
      } else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        completed = true;
        yield { type: 'turn_complete', turn: toTurn(event.response) };
        return;
      } else if (event.type === 'response.failed') {
        const outcome = failedResponse(event.response);
        if (outcome instanceof LlmError) throw outcome;
        completed = true;
        yield { type: 'turn_complete', turn: outcome };
        return;
      }
    }
    // The SDK ends the iteration quietly when the request is aborted.
    throw request.signal?.aborted ? new LlmError('cancelled') : new LlmError('malformed_output');
  } catch (err) {
    throw toLlmErrorFromOpenAi(err, request.signal);
  } finally {
    // The consumer stopped early (barge-in): do not keep paying for tokens nobody reads.
    if (!completed) stream?.controller.abort();
  }
}

/** A cheap authenticated call for checking a key: the ids of the models it can use. */
export async function listOpenAiModels(options: OpenAiClientOptions, signal?: AbortSignal): Promise<string[]> {
  const client = openAiClient({ ...options, maxRetries: 0 });
  try {
    const ids: string[] = [];
    for await (const model of client.models.list(signal === undefined ? {} : { signal })) {
      ids.push(model.id);
      if (ids.length >= MAX_MODELS) break;
    }
    return ids;
  } catch (err) {
    throw toLlmErrorFromOpenAi(err, signal);
  }
}

export const MAX_MODELS = 500;
