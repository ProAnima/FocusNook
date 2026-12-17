// Live smoke of the agent loop (AS-C3) and approvals (AS-C4), by hand (never in CI):
// spends the key owner's tokens.
//   node evals/agent.ts --model deepseek:deepseek-flash
// Runs a short conversation through runAgentTurn against an in-memory planner plus a fake
// outbound `email_send`, then approves the card the way the app would and runs it twice
// (the second run must be refused). Prints events, state and token counts. Keys only
// from the environment; nothing is really sent.
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createLlmProviders } from '../src/adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import { sha256Hex } from '../src/adapters/crypto/digest.ts';
import { MemoryApprovalStore } from '../src/adapters/store/memory/approvals.ts';
import { MemoryPlanner } from '../src/adapters/tools/memoryPlanner.ts';
import { runAgentTurn, type AgentDeps } from '../src/app/agentLoop.ts';
import { approvalGate, decideApproval, executeApproval, type ApprovalDeps } from '../src/app/approvals.ts';
import type { TurnEvent } from '../src/contracts/assistantApi.ts';
import { SecretValue } from '../src/domain/secret.ts';
import type { LlmMessage, LlmUsage } from '../src/ports/llm.ts';
import { MemoryAuditLog, TENANT } from '../test/support/approvals.ts';
import { withOutbox } from './outbox.ts';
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

const tools = withOutbox(planner);
const approvalDeps: ApprovalDeps = {
  store: new MemoryApprovalStore(), audit: new MemoryAuditLog(), sha256Hex, now: () => new Date(),
  timings: { ttlMs: { text: 60_000, voice: 60_000 }, cancelWindowMs: 1_000 },
};
const usage: LlmUsage[] = [];
const deps: AgentDeps = {
  llm, model, tools, approvals: approvalGate(approvalDeps, TENANT, []),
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
  'Адрес client@example.com, тема «Отчёт», текст: «Отчёт будет у вас завтра до 12:00». Отправляй.',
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

// The person taps "Send" on the card; after the cancel window the call runs once.
const cards = await approvalDeps.store.listOpen(TENANT, 10);
for (const card of cards) process.stdout.write(`\ncard ${card.tool} (${card.riskClass}):\n${card.preview}\n`);
const card = cards.find((c) => c.tool === 'email_send');
if (card) {
  const tampered = await decideApproval(approvalDeps, TENANT, card.id, { decision: 'approve', payloadHash: '0'.repeat(64) });
  const approved = await decideApproval(approvalDeps, TENANT, card.id, { decision: 'approve', payloadHash: card.payloadHash });
  await sleep(1_100);
  const first = await executeApproval({ ...approvalDeps, tools }, TENANT, card.id, AbortSignal.timeout(30_000));
  const second = await executeApproval({ ...approvalDeps, tools }, TENANT, card.id, AbortSignal.timeout(30_000));
  process.stdout.write(`approve with a wrong hash: ${JSON.stringify(tampered)}\n`);
  process.stdout.write(`approve: ${approved.ok}, run: ${first.ok ? first.approval.state : first.refusal}, run again: ${second.ok ? 'ran' : second.refusal}, sent: ${tools.sent.length}\n`);
}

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
