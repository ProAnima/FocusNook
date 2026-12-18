// Conversations on PostgreSQL: idempotent turns, history that never starts mid-exchange,
// content sealed at rest, tenant isolation, start-up recovery.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStoreFixture, type StoreFixture } from '../../../../test/support/store.ts';
import type { Tenant } from '../../../ports/tenants.ts';
import type { LlmMessage } from '../../../ports/llm.ts';
import type { NewMessage } from '../../../ports/conversations.ts';
import { withTenant } from './database.ts';
import { failInterruptedTurns } from './maintenance.ts';

const AT = new Date('2026-12-17T07:00:00.000Z');
const CLIENT = (n: number) => `0193a7c2-5b1e-7c3d-9f00-${String(n).padStart(12, '0')}`;

const user = (text: string): LlmMessage => ({ role: 'user', parts: [{ type: 'text', text }] });
const answer = (text: string): LlmMessage => ({ role: 'assistant', parts: [{ type: 'text', text }] });
const call: LlmMessage = { role: 'assistant', parts: [{ type: 'tool_call', id: 'c1', name: 'plan_items_list', input: {} }] };
const result: LlmMessage = { role: 'user', parts: [{ type: 'tool_result', callId: 'c1', content: '{"items":[]}', isError: false }] };

describe('conversation store', () => {
  let fx: StoreFixture;
  let a: Tenant;
  let b: Tenant;

  beforeEach(async () => {
    fx = await createStoreFixture();
    a = await fx.store.tenants.ensure('user-a');
    b = await fx.store.tenants.ensure('user-b');
  });
  afterEach(() => fx.db.close());

  async function turn(n: number, conversationId: string | null, messages: NewMessage[]) {
    const started = await fx.store.conversations.startTurn(a.id, { clientTurnId: CLIENT(n), conversationId, title: 'Секретный план', at: AT });
    if (started.kind !== 'started') throw new Error(started.kind);
    const end = { status: 'completed', stopReason: 'end_turn', failure: null } as const;
    await fx.store.conversations.finishTurn(a.id, { turnId: started.turnId, conversationId: started.conversationId, messages, end, at: AT });
    return started;
  }

  it('creates a conversation on the first turn and refuses a repeated clientTurnId', async () => {
    const first = await turn(1, null, [{ message: user('Привет'), text: 'Привет' }]);
    const again = await fx.store.conversations.startTurn(a.id, { clientTurnId: CLIENT(1), conversationId: null, title: 'x', at: AT });
    expect(again).toEqual({ kind: 'duplicate' });
    expect(await fx.store.conversations.list(a.id, 10)).toEqual([
      { id: first.conversationId, title: 'Секретный план', createdAt: AT, updatedAt: AT },
    ]);
  });

  it('replays history from a message the person wrote, never from inside a tool exchange', async () => {
    const first = await turn(1, null, [
      { message: user('Что на сегодня?'), text: 'Что на сегодня?' }, { message: call, text: null },
      { message: result, text: null }, { message: answer('Ничего.'), text: 'Ничего.' },
    ]);
    await turn(2, first.conversationId, [{ message: user('Спасибо'), text: 'Спасибо' }, { message: answer('Пожалуйста.'), text: 'Пожалуйста.' }]);
    expect(await fx.store.conversations.history(a.id, first.conversationId, 100)).toHaveLength(6);
    // The newest 5 start with the tool result: cut forward to "Спасибо".
    expect(await fx.store.conversations.history(a.id, first.conversationId, 5)).toEqual([user('Спасибо'), answer('Пожалуйста.')]);
    const visible = await fx.store.conversations.messages(a.id, first.conversationId, 10);
    expect(visible?.map((m) => m.text)).toEqual(['Что на сегодня?', 'Ничего.', 'Спасибо', 'Пожалуйста.']);
  });

  it('keeps titles, messages and texts sealed at rest', async () => {
    await turn(1, null, [{ message: user('Пароль от банка 4242'), text: 'Пароль от банка 4242' }]);
    const rows = await fx.db.transaction((client) => client.query<{ dump: string }>(
      `SELECT coalesce(encode(c.title, 'escape'), '') || encode(m.body, 'escape') || coalesce(encode(m.text, 'escape'), '') AS dump
       FROM messages m JOIN conversations c ON c.id = m.conversation_id`,
    ));
    const dump = rows.map((r) => r.dump).join('\n');
    expect(dump).not.toContain('4242');
    expect(dump).not.toContain('Секретный');
  });

  it('tenant B sees nothing of A and cannot continue A’s conversation', async () => {
    const first = await turn(1, null, [{ message: user('Привет'), text: 'Привет' }]);
    expect(await fx.store.conversations.list(b.id, 10)).toEqual([]);
    expect(await fx.store.conversations.messages(b.id, first.conversationId, 10)).toBeNull();
    expect(await fx.store.conversations.history(b.id, first.conversationId, 10)).toEqual([]);
    const steal = await fx.store.conversations.startTurn(b.id, { clientTurnId: CLIENT(9), conversationId: first.conversationId, title: 'x', at: AT });
    expect(steal).toEqual({ kind: 'no_conversation' });
    const raw = await withTenant(fx.db, b.id, (client) => client.query('SELECT id FROM messages'));
    expect(raw).toEqual([]);
  });

  it('marks turns of a stopped process failed at start-up', async () => {
    const started = await fx.store.conversations.startTurn(a.id, { clientTurnId: CLIENT(1), conversationId: null, title: 't', at: AT });
    expect(started.kind).toBe('started');
    expect(await failInterruptedTurns(fx.db, AT)).toBe(1);
    expect(await failInterruptedTurns(fx.db, AT)).toBe(0);
  });
});
