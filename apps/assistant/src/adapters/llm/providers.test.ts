// The provider factory: the right adapter per credential kind, and user endpoints always
// behind the SSRF guard — at the key check and at every call.
import { afterAll, describe, expect, it } from 'vitest';
import { collectTurn, llmFailure } from '../../../test/support/llm.ts';
import { fixture, replaying, type Reply } from '../../../test/support/replay.ts';
import { SecretValue, type ProviderKind } from '../../domain/credentials.ts';
import type { LlmRequest } from '../../ports/llm.ts';
import type { ProviderAccess } from '../../ports/llmProviders.ts';
import { createGuardedFetch, USER_ENDPOINT, type Resolver } from '../net/guardedFetch.ts';
import { createLlmProviders } from './providers.ts';

const REQUEST: LlmRequest = {
  model: 'm',
  system: 's',
  messages: [{ role: 'user', parts: [{ type: 'text', text: 'привет' }] }],
  tools: [],
  maxOutputTokens: 16,
};

function access(kind: ProviderKind, baseUrl: string | null = null): ProviderAccess {
  return { kind, apiKey: new SecretValue('sk-fixture-0123456789abcdef'), baseUrl };
}

const resolveTo =
  (address: string): Resolver =>
  () =>
    Promise.resolve([{ address, family: address.includes(':') ? 6 : 4 }]);

function guarded(resolver: Resolver) {
  const guard = { policy: USER_ENDPOINT, resolver };
  return { guard, fetch: createGuardedFetch(guard) };
}

describe('LlmProviders', () => {
  const metadata = guarded(resolveTo('169.254.169.254'));
  afterAll(() => metadata.fetch.close());

  it('creates the adapter of the credential kind', () => {
    const providers = createLlmProviders({ userEndpointFetch: metadata.fetch, userEndpointGuard: metadata.guard });
    expect(providers.create(access('anthropic')).id).toBe('anthropic');
    expect(providers.create(access('openai')).id).toBe('openai');
    expect(providers.create(access('openai_compatible', 'https://openrouter.ai/api/v1')).id).toBe('openai_compatible');
  });

  it('checks fixed-endpoint keys by listing models', async () => {
    const models: Record<'anthropic' | 'openai', Reply> = {
      anthropic: {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [{ id: 'claude-opus-5-5', type: 'model', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: null, last_id: null }),
      },
      openai: { status: 200, contentType: 'application/json', body: fixture('openai/models.json') },
    };
    for (const kind of ['anthropic', 'openai'] as const) {
      const replay = replaying(models[kind]);
      const providers = createLlmProviders({
        userEndpointFetch: metadata.fetch,
        userEndpointGuard: metadata.guard,
        providerFetch: replay.fetch,
      });
      expect((await providers.listModels(access(kind)))[0]).toMatch(/^(claude|gpt)/);
    }
  });

  it('a user endpoint that resolves to cloud metadata is refused at the key check', async () => {
    const providers = createLlmProviders({ userEndpointFetch: metadata.fetch, userEndpointGuard: metadata.guard });
    const err = await llmFailure(providers.listModels(access('openai_compatible', 'https://evil.example.com/v1')));
    expect(err).toMatchObject({ kind: 'endpoint_blocked', retryable: false });
  });

  it('…and at a call, after DNS changed since the check (rebinding)', async () => {
    let calls = 0;
    const rebinding: Resolver = () => {
      calls += 1;
      return Promise.resolve([{ address: calls === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }]);
    };
    const { guard, fetch } = guarded(rebinding);
    const providers = createLlmProviders({ userEndpointFetch: fetch, userEndpointGuard: guard, maxRetries: 0 });
    const llm = providers.create(access('openai_compatible', 'https://rebind.example.com/v1'));
    await providers.listModels(access('openai_compatible', 'https://rebind.example.com/v1')).catch(() => undefined);
    const err = await llmFailure(collectTurn(llm, REQUEST));
    expect(err.kind).toBe('endpoint_blocked');
    await fetch.close();
  });

  it('a user endpoint on a private network is refused at a call too', async () => {
    const { guard, fetch } = guarded(resolveTo('10.0.0.7'));
    const providers = createLlmProviders({ userEndpointFetch: fetch, userEndpointGuard: guard, maxRetries: 0 });
    const llm = providers.create(access('openai_compatible', 'https://intranet.example.com/v1'));
    expect((await llmFailure(collectTurn(llm, REQUEST))).kind).toBe('endpoint_blocked');
    await fetch.close();
  });
});
