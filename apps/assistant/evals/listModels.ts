// Lists the models a key can use, through the production adapter and SSRF guard.
// Keys come from the environment only: DEEPSEEK_API_KEY, KIMI_API_KEY.
import { createLlmProviders } from '../src/adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import { SecretValue } from '../src/domain/secret.ts';
import { PROVIDERS } from './providers.ts';

const guard = { policy: USER_ENDPOINT };
const fetch = createGuardedFetch(guard);
const providers = createLlmProviders({ userEndpointFetch: fetch, userEndpointGuard: guard });
for (const provider of Object.values(PROVIDERS)) {
  const key = process.env[provider.keyEnv];
  if (!key) continue;
  try {
    const models = await providers.listModels({ kind: 'openai_compatible', apiKey: new SecretValue(key), baseUrl: provider.baseUrl });
    process.stdout.write(`${provider.id}: ${models.join(', ')}\n`);
  } catch (err) {
    process.stdout.write(`${provider.id}: failed ${(err as { kind?: string }).kind ?? 'unknown'}\n`);
  }
}
await fetch.close();
