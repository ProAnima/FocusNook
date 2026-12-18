// Turns through the service (AS-C5): stored history, idempotency, one turn per
// conversation, budget, cancel, a missing model.
import { afterEach, describe, expect, it } from 'vitest';
import { createAssistantApp, turnRequest, type AssistantApp } from '../../test/support/assistantApp.ts';
import type { TurnEvent } from '../contracts/assistantApi.ts';
import type { StartedTurn } from './turns.ts';

let app: AssistantApp;
afterEach(() => app.fx.db.close());

async function play(started: StartedTurn | string): Promise<TurnEvent[]> {
  if (typeof started === 'string') throw new Error(`refused: ${started}`);
  const events: TurnEvent[] = [];
  await started.run((e) => events.push(e));
  return events;
}

describe('turn service', () => {
  it('saves the turn and replays it as history next time', async () => {
    app = await createAssistantApp({ script: [
      { toolCalls: [{ name: 'plan_items_create', input: { title: 'Отчёт', planDate: '2026-12-18' } }] },
      { text: ['Добавил ', 'задачу.'] },
      { text: ['Да, на завтра.'] },
    ] });
    const first = await app.turns.start(app.tenant, turnRequest('Добавь отчёт на завтра'));
    if (typeof first === 'string') throw new Error(first);
    await play(first);
    const second = await app.turns.start(app.tenant, turnRequest('Точно на завтра?', { conversationId: first.conversationId }));
    await play(second);

    // The second request carries the first turn: user, tool call, tool result, answer.
    const replay = app.llm.requests[2]?.messages ?? [];
    expect(replay.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    const visible = await app.fx.store.conversations.messages(app.tenant, first.conversationId, 10);
    expect(visible?.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Добавь отчёт на завтра'], ['assistant', 'Добавил задачу.'],
      ['user', 'Точно на завтра?'], ['assistant', 'Да, на завтра.'],
    ]);
    const [conversation] = await app.fx.store.conversations.list(app.tenant, 10);
    expect(conversation?.title).toBe('Добавь отчёт на завтра');
    expect(await app.fx.store.usageLedger.totalsSince(app.tenant, new Date(0))).toHaveLength(1);
  });

  it('never runs a repeated clientTurnId twice', async () => {
    app = await createAssistantApp({ script: [{ text: ['Ок.'] }] });
    const request = turnRequest('Привет');
    await play(await app.turns.start(app.tenant, request));
    expect(await app.turns.start(app.tenant, request)).toBe('conflict');
    expect(app.llm.requests).toHaveLength(1);
  });

  it('allows one running turn per conversation', async () => {
    app = await createAssistantApp({ script: [{ text: ['Ок.'] }, { text: ['a', 'b', 'c'], deltaDelayMs: 30 }, { text: ['Ок.'] }] });
    const first = await app.turns.start(app.tenant, turnRequest('Привет'));
    if (typeof first === 'string') throw new Error(first);
    await play(first);
    const slow = await app.turns.start(app.tenant, turnRequest('Медленно', { conversationId: first.conversationId }));
    if (typeof slow === 'string') throw new Error(slow);
    const running = play(slow);
    expect(await app.turns.start(app.tenant, turnRequest('Ещё', { conversationId: first.conversationId }))).toBe('conflict');
    await running;
    expect(typeof (await app.turns.start(app.tenant, turnRequest('Теперь', { conversationId: first.conversationId })))).toBe('object');
  });

  it('refuses an unknown conversation, another tenant’s one and an impossible date', async () => {
    app = await createAssistantApp({ script: [{ text: ['Ок.'] }] });
    const mine = await app.turns.start(app.tenant, turnRequest('Привет'));
    if (typeof mine === 'string') throw new Error(mine);
    await play(mine);
    expect(await app.turns.start(app.other, turnRequest('Чужая', { conversationId: mine.conversationId }))).toBe('not_found');
    expect(await app.turns.start(app.tenant, turnRequest('Нет', { conversationId: '0193a7c2-5b1e-7c3d-9f00-ffffffffffff' }))).toBe('not_found');
    expect(await app.turns.start(app.tenant, turnRequest('Дата', { localTime: '2026-02-30T10:00' }))).toBe('invalid_local_time');
  });

  it('stops at the daily budget', async () => {
    app = await createAssistantApp({ script: [{ text: ['Ок.'], usage: { inputTokens: 900, outputTokens: 200 } }], dailyTokenQuota: 1_000 });
    await play(await app.turns.start(app.tenant, turnRequest('Привет')));
    expect(await app.turns.start(app.tenant, turnRequest('Ещё'))).toBe('quota_exceeded');
    app.clock.advance(24 * 60 * 60_000);
    expect(typeof (await app.turns.start(app.tenant, turnRequest('Новый день')))).toBe('object');
  });

  it('cancels a running turn by id, for its own tenant only', async () => {
    app = await createAssistantApp({ script: [{ text: ['a', 'b', 'c', 'd'], deltaDelayMs: 40 }] });
    const turn = await app.turns.start(app.tenant, turnRequest('Длинный ответ'));
    if (typeof turn === 'string') throw new Error(turn);
    const running = play(turn);
    expect(app.turns.cancel(app.other, turn.turnId)).toBe(false);
    expect(app.turns.cancel(app.tenant, turn.turnId)).toBe(true);
    expect((await running).at(-1)).toMatchObject({ type: 'turn_completed', stopReason: 'cancelled' });
    expect(app.turns.cancel(app.tenant, turn.turnId)).toBe(false);
  });

  it('a fault before the model still gives the client a start and an end', async () => {
    app = await createAssistantApp({ script: [], brokenModelLookup: true });
    const turn = await app.turns.start(app.tenant, turnRequest('Привет'));
    if (typeof turn === 'string') throw new Error(turn);
    const events: TurnEvent[] = [];
    await expect(turn.run((e) => events.push(e))).rejects.toThrow('keyring down');
    expect(events).toEqual([
      { type: 'turn_started', turnId: turn.turnId, conversationId: turn.conversationId },
      { type: 'turn_failed', turnId: turn.turnId, error: 'internal' },
    ]);
    const again = await app.turns.start(app.tenant, turnRequest('Ещё', { conversationId: turn.conversationId }));
    expect(typeof again).toBe('object'); // the conversation is free again
  });

  it('without a model: says so and keeps no messages', async () => {
    app = await createAssistantApp({ script: [], noModel: true });
    const turn = await app.turns.start(app.tenant, turnRequest('Привет'));
    if (typeof turn === 'string') throw new Error(turn);
    expect((await play(turn)).map((e) => e.type)).toEqual(['turn_started', 'turn_failed']);
    expect(await app.fx.store.conversations.messages(app.tenant, turn.conversationId, 10)).toEqual([]);
  });
});
