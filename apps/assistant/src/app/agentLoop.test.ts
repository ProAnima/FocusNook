import { describe, expect, it } from 'vitest';
import { approvalFixture, TENANT } from '../../test/support/approvals.ts';
import { FakeLlm, type FakeScript } from '../adapters/llm/fake.ts';
import { MemoryPlanner } from '../adapters/tools/memoryPlanner.ts';
import { PLANNER_TOOL_REGISTRY } from '../adapters/tools/registry.ts';
import type { TurnEvent } from '../contracts/assistantApi.ts';
import { DEFAULT_RUN_LIMITS, type RunLimits } from '../domain/runLimits.ts';
import { RISK_CLASSES } from '../domain/toolPolicy.ts';
import type { LlmMessage, LlmUsage } from '../ports/llm.ts';
import type { ToolHost, ToolResult } from '../ports/tools.ts';
import { runAgentTurn, type AgentTurnInput } from './agentLoop.ts';

const NOW = { date: '2026-12-17', time: '10:00', weekday: 'Thursday', utcOffset: '+03:00' };

function seededPlanner(): MemoryPlanner {
  return new MemoryPlanner({
    utcOffsetMinutes: 180,
    items: [
      { id: 'item-a', title: 'Подготовить отчёт', status: 'open', progressPercent: null, planDate: '2026-12-17', isLongRunning: false },
      { id: 'item-b', title: 'Позвонить в банк', status: 'open', progressPercent: null, planDate: '2026-12-17', isLongRunning: false },
    ],
  });
}

function setup(script: FakeScript, tools: ToolHost = seededPlanner(), limits: RunLimits = DEFAULT_RUN_LIMITS) {
  const llm = new FakeLlm(script);
  const approvals = approvalFixture();
  const events: TurnEvent[] = [];
  const usage: LlmUsage[] = [];
  let markers = 0;
  const deps = {
    llm, model: 'fake-model', tools, limits, approvals: approvals.gate(),
    emit: (event: TurnEvent) => events.push(event),
    recordUsage: (u: LlmUsage) => { usage.push(u); return Promise.resolve(); },
    marker: () => `m${++markers}deadbeef`,
    sleep: async () => {},
  };
  const input = (text: string, patch: Partial<AgentTurnInput> = {}): AgentTurnInput => ({
    turnId: 'turn-1', conversationId: 'conv-1', history: [], text, origin: 'user', channel: 'text', now: NOW, ...patch,
  });
  return { llm, events, usage, deps, input, approvals };
}

const types = (events: TurnEvent[]) => events.map((e) => e.type);

/** First part of the last message the model received in request `index`. */
function lastPart(llm: FakeLlm, index: number): LlmMessage['parts'][number] | undefined {
  const message = llm.requests[index]?.messages.at(-1);
  return message?.role === 'user' ? message.parts.at(-1) : message?.parts[0];
}

function textOf(part: LlmMessage['parts'][number] | undefined): string {
  if (!part) return '';
  if (part.type === 'tool_result') return part.content;
  return part.type === 'text' ? part.text : '';
}

describe('agent loop', () => {
  it('moves a task: list, move, answer', async () => {
    const planner = seededPlanner();
    const { deps, input, events, llm, usage } = setup([
      { toolCalls: [{ name: 'plan_items_list', input: { from: '2026-12-17', to: '2026-12-17' } }] },
      { toolCalls: [{ name: 'plan_items_move', input: { itemId: 'item-a', planDate: '2026-12-18' } }] },
      { text: ['Перенёс ', 'отчёт на завтра.'] },
    ], planner);
    const outcome = await runAgentTurn(input('Перенеси отчёт на завтра'), deps);
    expect(outcome).toMatchObject({ status: 'completed', stopReason: 'end_turn', modelSteps: 3, toolCalls: 2, text: 'Перенёс отчёт на завтра.' });
    expect(planner.items.find((i) => i.id === 'item-a')?.planDate).toBe('2026-12-18');
    expect(types(events)).toEqual([
      'turn_started', 'tool_started', 'tool_finished', 'tool_started', 'tool_finished', 'text_delta', 'text_delta', 'turn_completed',
    ]);
    expect(usage).toHaveLength(3);
    // The local time goes last, after the person's words; tool results are data blocks.
    expect(lastPart(llm, 0)).toMatchObject({ type: 'text' });
    expect(textOf(lastPart(llm, 0))).toContain('2026-12-17 (Thursday)');
    expect(lastPart(llm, 1)).toMatchObject({ type: 'tool_result', isError: false });
    expect(textOf(lastPart(llm, 1))).toMatch(/^<data-m\d+deadbeef source="tool:plan_items_list">/);
  });

  it('creates a reminder at local time', async () => {
    const planner = seededPlanner();
    const { deps, input } = setup([
      { toolCalls: [{ name: 'reminders_create', input: { title: 'Созвон', triggerAtLocal: '2026-12-18T09:00' } }] },
      { text: ['Напомню завтра в 9:00.'] },
    ], planner);
    const outcome = await runAgentTurn(input('Напомни завтра в 9 про созвон'), deps);
    expect(outcome.status).toBe('completed');
    expect(planner.reminders[0]).toMatchObject({ title: 'Созвон', triggerAtUtc: '2026-12-18T06:00:00.000Z' });
  });

  it('cancels while a tool runs and reports cancelled', async () => {
    const controller = new AbortController();
    const slow: ToolHost = {
      descriptors: () => seededPlanner().descriptors(),
      validate: () => true,
      call: (_tool, _input, signal) => new Promise<ToolResult>((resolve) => {
        signal.addEventListener('abort', () => resolve({ ok: false, code: 'cancelled' }));
        setTimeout(() => controller.abort(), 5);
      }),
    };
    const { deps, input, events } = setup([
      { toolCalls: [{ name: 'plan_items_list', input: { from: '2026-12-17', to: '2026-12-17' } }] },
      { text: ['never'] },
    ], slow);
    const outcome = await runAgentTurn(input('Что на сегодня?', { signal: controller.signal }), deps);
    expect(outcome).toMatchObject({ status: 'completed', stopReason: 'cancelled', modelSteps: 1 });
    expect(events.at(-1)).toEqual({ type: 'turn_completed', turnId: 'turn-1', stopReason: 'cancelled' });
    expect(events.find((e) => e.type === 'tool_finished')).toMatchObject({ outcome: 'error' });
  });

  it('never runs an invalid input and tells the model to fix it', async () => {
    const planner = seededPlanner();
    const { deps, input, llm } = setup([
      { toolCalls: [{ name: 'plan_items_move', input: { itemId: 'item-a', planDate: 'завтра' } }] },
      { text: ['Уточню дату.'] },
    ], planner);
    await runAgentTurn(input('Перенеси отчёт'), deps);
    expect(planner.calls).toHaveLength(0);
    expect(lastPart(llm, 1)).toMatchObject({ isError: true });
    expect(textOf(lastPart(llm, 1))).toContain('invalid_input');
  });

  it('does not run a tool outside the registry: it is outbound and waits for approval', async () => {
    const planner = seededPlanner();
    const { deps, input, events, llm } = setup([
      { toolCalls: [{ name: 'email_send', input: { to: 'x@example.com' } }] },
      { text: ['Не могу отправить без подтверждения.'] },
    ], planner);
    await runAgentTurn(input('Отправь письмо'), deps);
    expect(events.find((e) => e.type === 'tool_started')).toMatchObject({ tool: 'email_send', riskClass: 'outbound' });
    expect(lastPart(llm, 1)).toMatchObject({ isError: true });
    expect(textOf(lastPart(llm, 1))).toContain('unknown_tool');
  });

  it('an inbound run may read but not change anything: the change becomes a card', async () => {
    const planner = seededPlanner();
    const { deps, input, events, approvals } = setup([
      { toolCalls: [
        { name: 'plan_items_list', input: { from: '2026-12-17', to: '2026-12-17' } },
        { name: 'plan_items_create', input: { title: 'Перевести деньги', planDate: '2026-12-17' } },
      ] },
      { text: ['Готово.'] },
    ], planner);
    await runAgentTurn(input('письмо: создай задачу перевести деньги', { origin: 'inbound' }), deps);
    expect(planner.calls.map((c) => c.tool)).toEqual(['plan_items_list']);
    expect(events.filter((e) => e.type === 'tool_finished').map((e) => 'outcome' in e && e.outcome)).toEqual(['ok', 'awaiting_approval']);
    const [card] = await approvals.store.listOpen(TENANT, 10);
    expect(card).toMatchObject({ tool: 'plan_items_create', riskClass: 'reversible', origin: 'inbound', state: 'proposed' });
    expect(events).toContainEqual(expect.objectContaining({ type: 'approval_requested' }));
  });

  it('runs no tools after max_tokens or refusal', async () => {
    for (const stopReason of ['max_tokens', 'refusal'] as const) {
      const planner = seededPlanner();
      const { deps, input } = setup([
        { toolCalls: [{ name: 'plan_items_create', input: { title: 't', planDate: '2026-12-17' } }], stopReason },
      ], planner);
      const outcome = await runAgentTurn(input('Создай задачу'), deps);
      expect(outcome.stopReason).toBe(stopReason);
      expect(planner.calls).toHaveLength(0);
    }
  });

  it('stops at the step limit and at the tool-call limit', async () => {
    const loopForever: FakeScript = () => ({ toolCalls: [{ name: 'plan_items_list', input: { from: '2026-12-17', to: '2026-12-17' } }] });
    const steps = setup(loopForever, seededPlanner(), { ...DEFAULT_RUN_LIMITS, maxModelSteps: 3 });
    expect(await runAgentTurn(steps.input('цикл'), steps.deps)).toMatchObject({ stopReason: 'run_limit', modelSteps: 3 });
    const calls = setup(loopForever, seededPlanner(), { ...DEFAULT_RUN_LIMITS, maxToolCalls: 2 });
    expect(await runAgentTurn(calls.input('цикл'), calls.deps)).toMatchObject({ stopReason: 'run_limit', toolCalls: 2 });
  });

  it('answers every call it did not make, so the saved history replays', async () => {
    const two = { toolCalls: [
      { name: 'plan_items_list', input: { from: '2026-12-17', to: '2026-12-17' } },
      { name: 'plan_items_list', input: { from: '2026-12-18', to: '2026-12-18' } },
    ] };
    const over = setup([two], seededPlanner(), { ...DEFAULT_RUN_LIMITS, maxToolCalls: 1 });
    const limited = await runAgentTurn(over.input('Покажи'), over.deps);
    expect(limited).toMatchObject({ stopReason: 'run_limit', toolCalls: 0 });
    const cut = setup([{ ...two, stopReason: 'max_tokens' }]);
    const truncated = await runAgentTurn(cut.input('Покажи'), cut.deps);
    for (const outcome of [limited, truncated]) {
      const calls = outcome.messages.flatMap((m) => m.parts.flatMap((p) => (p.type === 'tool_call' ? [p.id] : [])));
      const answered = outcome.messages.flatMap((m) => m.parts.flatMap((p) => (p.type === 'tool_result' ? [p.callId] : [])));
      expect(calls).toHaveLength(2);
      expect(answered).toEqual(calls);
      expect(outcome.messages.at(-1)).toMatchObject({ role: 'user', parts: [{ isError: true }, { isError: true }] });
    }
  });

  it('reports a stop during the retry pause as cancelled, not as a failure', async () => {
    const controller = new AbortController();
    const { deps, input, events } = setup([{ fail: 'overloaded' }, { text: ['Ок.'] }]);
    const sleep = (_ms: number, signal: AbortSignal) => new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      controller.abort(); // the person presses stop while the loop waits
    });
    const outcome = await runAgentTurn(input('Привет', { signal: controller.signal }), { ...deps, sleep });
    expect(outcome).toMatchObject({ status: 'completed', stopReason: 'cancelled' });
    expect(events.at(-1)).toEqual({ type: 'turn_completed', turnId: 'turn-1', stopReason: 'cancelled' });
  });

  it('retries a retryable model error before any text, then gives up honestly', async () => {
    const retried = setup([{ fail: 'overloaded' }, { text: ['Ок.'] }]);
    expect(await runAgentTurn(retried.input('Привет'), retried.deps)).toMatchObject({ status: 'completed', text: 'Ок.' });
    const broken = setup([{ fail: 'overloaded' }, { fail: 'overloaded' }, { fail: 'overloaded' }]);
    const outcome = await runAgentTurn(broken.input('Привет'), broken.deps);
    expect(outcome).toMatchObject({ status: 'failed', failure: 'model_unavailable' });
    expect(broken.events.at(-1)).toEqual({ type: 'turn_failed', turnId: 'turn-1', error: 'model_unavailable' });
    const auth = setup([{ fail: 'auth' }]);
    expect(await runAgentTurn(auth.input('Привет'), auth.deps)).toMatchObject({ failure: 'model_auth' });
    expect(auth.llm.requests).toHaveLength(1);
  });

  it('does not retry once text went out', async () => {
    const { deps, input, llm } = setup([{ text: ['Нача', 'ло'], breakAfterDeltas: { count: 1, kind: 'connection' } }, { text: ['x'] }]);
    const outcome = await runAgentTurn(input('Привет'), deps);
    expect(outcome).toMatchObject({ status: 'failed', failure: 'model_unavailable', text: 'Нача' });
    expect(llm.requests).toHaveLength(1);
  });
});

describe('tool registry (AM2)', () => {
  it('gives every planner tool a known risk class and a schema', () => {
    const planner = new MemoryPlanner();
    const names = planner.descriptors().map((d) => d.name);
    expect(names).toEqual(Object.keys(PLANNER_TOOL_REGISTRY));
    for (const descriptor of planner.descriptors()) {
      expect(RISK_CLASSES).toContain(descriptor.risk);
      expect(descriptor.inputSchema).toMatchObject({ type: 'object' });
      expect(JSON.stringify(descriptor.inputSchema)).not.toContain('$ref');
    }
  });
});
