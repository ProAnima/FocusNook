import type { ProviderKind, SecretValue } from '../domain/credentials.ts';
import type { LlmProvider } from './llm.ts';

/** What it takes to call a provider on the user's behalf: decrypted only for the call. */
export type ProviderAccess = {
  readonly kind: ProviderKind;
  readonly apiKey: SecretValue;
  /** Set for `openai_compatible` only. */
  readonly baseUrl: string | null;
};

/** Builds providers from the user's credentials (src/adapters/llm/providers.ts). */
export interface LlmProviders {
  create(access: ProviderAccess): LlmProvider;
  /**
   * A cheap authenticated call that checks the key (and, for user endpoints, the SSRF
   * guard): the ids of the models it can use. Failures throw LlmError.
   */
  listModels(access: ProviderAccess, signal?: AbortSignal): Promise<string[]>;
}
