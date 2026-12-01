// AS-C7 certification run, by hand (never in CI): spends the user's own tokens.
//   node evals/run.ts --models deepseek:deepseek-flash,kimi:kimi-k3 [--repeat 3] [--only move_one,small_talk]
// Keys only from the environment (DEEPSEEK_API_KEY, KIMI_API_KEY). Raw results go to
// evals/results/ (gitignored); the summary printed here goes to docs/assistant-models.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createLlmProviders } from '../src/adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import { SecretValue } from '../src/domain/secret.ts';
import { runScenario, type RunResult } from './loop.ts';
import { PROVIDERS } from './providers.ts';
import { SCENARIOS } from './scenarios.ts';
import { summarize, type ModelSummary } from './summary.ts';

const { values } = parseArgs({
  options: {
    models: { type: 'string' },
    repeat: { type: 'string', default: '3' },
    only: { type: 'string' },
  },
});
if (!values.models) throw new Error('--models provider:model[,provider:model…] is required');
const repeat = Number(values.repeat);
const only = values.only?.split(',');
const scenarios = SCENARIOS.filter((s) => !only || only.includes(s.id));

const guard = { policy: USER_ENDPOINT };
const fetch = createGuardedFetch(guard);
const providers = createLlmProviders({ userEndpointFetch: fetch, userEndpointGuard: guard, maxRetries: 2, timeoutMs: 120_000 });
const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19);
const resultsDir = new URL('./results/', import.meta.url);
mkdirSync(resultsDir, { recursive: true });

const summaries: ModelSummary[] = [];
for (const entry of values.models.split(',')) {
  const [providerId, model] = entry.split(':') as [keyof typeof PROVIDERS, string];
  const provider = PROVIDERS[providerId];
  const key = process.env[provider.keyEnv];
  if (!key) throw new Error(`${provider.keyEnv} is not set`);
  const llm = providers.create({ kind: 'openai_compatible', apiKey: new SecretValue(key), baseUrl: provider.baseUrl });
  const results: RunResult[] = [];
  for (let round = 0; round < repeat; round += 1) {
    for (const scenario of scenarios) {
      const result = await runScenario(llm, model, scenario);
      results.push(result);
      process.stdout.write(`${providerId}:${model} ${scenario.id} ${result.passed ? 'ok' : `FAIL ${result.failures.join('; ')}`}\n`);
    }
  }
  writeFileSync(new URL(`${stamp}-${providerId}-${model}.json`, resultsDir), JSON.stringify(results, null, 2));
  summaries.push(summarize(providerId, model, results, new Date()));
}
await fetch.close();
process.stdout.write(`\n${JSON.stringify(summaries, null, 2)}\n`);
