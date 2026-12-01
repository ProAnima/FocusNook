// LlmProviders: a provider per credential kind. A new kind is a new entry here plus its
// adapter, not a branch in the core (AGENTS.md, Open/Closed).
import type { ProviderKind } from '../../domain/credentials.ts';
import { LlmError, type LlmProvider } from '../../ports/llm.ts';
import type { LlmProviders, ProviderAccess } from '../../ports/llmProviders.ts';
import { preflightEndpoint, type GuardedFetchOptions } from '../net/guardedFetch.ts';
import { createAnthropicProvider, listAnthropicModels } from './anthropic.ts';
import { createOpenAiProvider, listOpenAiModels } from './openai.ts';
import { createOpenAiCompatibleProvider, listOpenAiCompatibleModels, type OpenAiCompatibleOptions } from './openaiCompatible.ts';
import { toLlmErrorFromOpenAi } from './openaiErrors.ts';

export type LlmProvidersOptions = {
  /** fetch for user-typed endpoints: createGuardedFetch(USER_ENDPOINT), shared by all tenants. */
  readonly userEndpointFetch: typeof fetch;
  /** The same guard options, for checking an endpoint before the first call. */
  readonly userEndpointGuard: GuardedFetchOptions;
  readonly timeoutMs?: number;
  /** SDK retries before a stream starts (default 2); a blocked endpoint is retried too, and blocked again. */
  readonly maxRetries?: number;
  /** Tests: replace the fetch of the fixed provider endpoints (Anthropic, OpenAI). */
  readonly providerFetch?: typeof fetch;
};

type Kind = {
  create(access: ProviderAccess): LlmProvider;
  listModels(access: ProviderAccess, signal: AbortSignal | undefined): Promise<string[]>;
};

function sdkOptions(options: LlmProvidersOptions): { timeoutMs?: number; maxRetries?: number } {
  return {
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
  };
}

function compatibleOptions(access: ProviderAccess, options: LlmProvidersOptions): OpenAiCompatibleOptions {
  if (access.baseUrl === null) throw new LlmError('invalid_request');
  return {
    apiKey: access.apiKey.reveal(),
    baseURL: access.baseUrl,
    fetch: options.userEndpointFetch,
    ...sdkOptions(options),
  };
}

function kinds(options: LlmProvidersOptions): Record<ProviderKind, Kind> {
  const fixed = (access: ProviderAccess) => ({
    apiKey: access.apiKey.reveal(),
    ...sdkOptions(options),
    ...(options.providerFetch === undefined ? {} : { fetch: options.providerFetch }),
  });
  return {
    anthropic: {
      create: (access) => createAnthropicProvider(fixed(access)),
      listModels: (access, signal) => listAnthropicModels(fixed(access), signal),
    },
    openai: {
      create: (access) => createOpenAiProvider(fixed(access)),
      listModels: (access, signal) => listOpenAiModels(fixed(access), signal),
    },
    openai_compatible: {
      create: (access) => createOpenAiCompatibleProvider(compatibleOptions(access, options)),
      async listModels(access, signal) {
        const compatible = compatibleOptions(access, options);
        // A quick, typed answer for an obviously private endpoint; the guarded fetch
        // checks again on every request (DNS may change after this).
        await preflightEndpoint(new URL(compatible.baseURL), options.userEndpointGuard).catch((err: unknown) => {
          throw toLlmErrorFromOpenAi(err, signal);
        });
        return listOpenAiCompatibleModels(compatible, signal);
      },
    },
  };
}

export function createLlmProviders(options: LlmProvidersOptions): LlmProviders {
  const byKind = kinds(options);
  return {
    create: (access) => byKind[access.kind].create(access),
    listModels: (access, signal) => byKind[access.kind].listModels(access, signal),
  };
}
