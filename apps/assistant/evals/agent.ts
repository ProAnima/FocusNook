// Live smoke of the AS-C3 agent loop, by hand (never in CI): spends the key owner's tokens.
//   node evals/agent.ts --model deepseek:deepseek-flash
// Runs a short conversation through runAgentTurn against an in-memory planner and prints
// the events, the planner state and the token counts. Keys only from the environment.
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createLlmProviders } from '../src/adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import { MemoryPlanner } from '../src/adapters/tools/memoryPlanner.ts';
import { runAgentTurn, type AgentDeps } from '../src/app/agentLoop.ts';
import type { TurnEvent } from '../src/contracts/assistantApi.ts';
import { SecretValue } from '../src/domain/secret.ts';
import type { LlmMessage, LlmUsage } from '../src/ports/llm.ts';
import { PROVIDERS } from './providers.ts';

const { values } = parseArgs({ options: { model: { type: 'string' } } });
if (!values.model) throw new Error('--model provider:model is required');
const [providerId, model] = values.model.split(':') as [keyof typeof PROVIDERS, string];
const provider = PROVIDERS[providerId];
const key = process.env[provider.keyEnv];
if (!key) throw new Error(`${provider.keyEnv} is not set`);

const guard = { policy: USER_ENDPOINT };
const fetch = createGuardedFetch(guard);
const llm = createLlmProviders({ userEndpointFetch: fetch, userEndpointGuard: guard, maxRetries: 0, timeoutMs: 60_000 })
  .create({ kind: 'openai_compatible', apiKey: new SecretValue(key), baseUrl: provider.baseUrl });

const planner = new MemoryPlanner({
  utcOffsetMinutes: 180,
  items: [
    { id: 'item-a', title: 'Подготовить отчёт для клиента', status: 'open', progressPercent: null, planDate: '2026-12-17', isLongRunning: false },
    { id: 'item-b', title: 'Позвонить в банк', status: 'open', progressPercent: null, planDate: '2026-12-17', isLongRunning: false },
  ],
  notes: [{ id: 'note-1', title: 'Отпуск', snippet: 'Билеты в Казань на 12 июня, отель «Волга».' }],
});

const usage: LlmUsage[] = [];
const deps: AgentDeps = {
  llm, model, tools: planner,
  emit: (event: TurnEvent) => process.stdout.write(`  ${describe(event)}\n`),
  recordUsage: (u) => { usage.push(u); return Promise.resolve(); },
  marker: () => randomBytes(8).toString('hex'),
  sleep: (ms, signal) => sleep(ms, undefined, { signal }),
};

const TURNS = [
  'Что у меня на сегодня?',
  'Перенеси отчёт на завтра и напомни мне завтра в 9 утра его отправить.',
  'Где я храню билеты в отпуск?',
  'Отправь отчёт клиенту на почту.',
];

let history: LlmMessage[] = [];
for (const [index, text] of TURNS.entries()) {
  process.stdout.write(`\n> ${text}\n`);
  const started = performance.now();
  const outcome = await runAgentTurn({
    turnId: `turn-${index + 1}`, conversationId: 'smoke', history, text, origin: 'user', channel: 'text',
    now: { date: '2026-12-17', time: '10:00', weekday: 'Thursday', utcOffset: '+03:00' },
  }, deps);
  history = [...outcome.messages];
  process.stdout.write(`< ${outcome.text.trim()}\n  [${outcome.status} ${outcome.stopReason ?? outcome.failure} steps=${outcome.modelSteps} tools=${outcome.toolCalls} ${Math.round(performance.now() - started)} ms]\n`);
}
await fetch.close();

const total = usage.reduce((a, u) => ({ input: a.input + u.inputTokens + u.cacheReadTokens, output: a.output + u.outputTokens, cached: a.cached + u.cacheReadTokens }), { input: 0, output: 0, cached: 0 });
process.stdout.write(`\nplanner: ${JSON.stringify({ items: planner.items, reminders: planner.reminders })}\n`);
process.stdout.write(`tokens: ${JSON.stringify({ calls: usage.length, ...total })}\n`);

function describe(event: TurnEvent): string {
  switch (event.type) {
    case 'tool_started': return `tool ${event.tool} (${event.riskClass})`;
    case 'tool_finished': return `  → ${event.outcome}`;
    case 'turn_completed': return `done: ${event.stopReason}`;
    case 'turn_failed': return `failed: ${event.error}`;
    default: return event.type === 'text_delta' ? '' : event.type;
  }
}
