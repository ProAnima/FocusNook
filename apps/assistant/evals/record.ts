// Records live Chat Completions streams as test fixtures (test/fixtures/openai-compatible/live/).
// Only response bodies are saved, never request headers (the key travels in those).
//   node evals/record.ts            (needs DEEPSEEK_API_KEY)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createOpenAiCompatibleProvider } from '../src/adapters/llm/openaiCompatible.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import type { LlmRequest } from '../src/ports/llm.ts';
import { PROVIDERS } from './providers.ts';
import { PLANNER_SYSTEM } from './scenarios.ts';
import { PLANNER_TOOLS } from './tools.ts';

const OUT = new URL('../test/fixtures/openai-compatible/live/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const guarded = createGuardedFetch({ policy: USER_ENDPOINT });
let target = '';
const recording = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const response = await guarded(input, init);
  const body = await response.text();
  if (target) writeFileSync(new URL(target, OUT), body.replaceAll('\r\n', '\n'));
  return new Response(body, { status: response.status, headers: response.headers });
};

const key = process.env[PROVIDERS.deepseek.keyEnv];
if (!key) throw new Error('DEEPSEEK_API_KEY is not set');
const llm = createOpenAiCompatibleProvider({ apiKey: key, baseURL: PROVIDERS.deepseek.baseUrl, fetch: recording, maxRetries: 0 });

const CASES: { file: string; model: string; request: Omit<LlmRequest, 'model'> }[] = [
  {
    file: 'deepseek-flash-text.sse',
    model: 'deepseek-flash',
    request: { system: PLANNER_SYSTEM, messages: [{ role: 'user', parts: [{ type: 'text', text: 'Привет! Ответь одной фразой.' }] }], tools: [], maxOutputTokens: 200 },
  },
  {
    file: 'deepseek-flash-tool-call.sse',
    model: 'deepseek-flash',
    request: {
      system: PLANNER_SYSTEM,
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Перенеси задачу item-1 на 2026-12-02. Id уже известен, сразу вызывай инструмент.' }] }],
      tools: PLANNER_TOOLS.filter((tool) => tool.name === 'plan_items_move'),
      maxOutputTokens: 300,
    },
  },
];

for (const recordCase of CASES) {
  target = recordCase.file;
  for await (const event of llm.stream({ ...recordCase.request, model: recordCase.model })) {
    if (event.type === 'turn_complete') process.stdout.write(`${recordCase.file}: ${event.turn.stopReason}\n`);
  }
}
target = '';
await guarded.close();
