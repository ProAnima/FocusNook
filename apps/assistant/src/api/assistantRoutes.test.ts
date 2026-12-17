// AS-C5 acceptance over real HTTP: two devices of one account listen to /v1/events; a
// turn on the laptop opens a card, the phone approves it, the card closes on both and the
// call runs once. Bodies are checked against the contract; errors are codes.
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAssistantApp, turnRequest, type AssistantApp } from '../../test/support/assistantApp.ts';
import type { DeviceAccess } from '../app/deviceAccess.ts';
import type { ConversationReader } from '../app/turns.ts';
import type { DeviceEvent, TurnEvent } from '../contracts/assistantApi.ts';
import { createLogger } from '../log/logger.ts';
import { registerAssistantRoutes } from './assistantRoutes.ts';
import { buildServer } from './server.ts';

let app: AssistantApp;
let close: () => Promise<void>;
afterEach(async () => {
  await close();
  await app.fx.db.close();
});

type RouteOverrides = { readonly eventStreamLifetimeMs?: number; readonly conversations?: ConversationReader };

async function serve(options: Parameters<typeof createAssistantApp>[0], overrides: RouteOverrides = {}) {
  app = await createAssistantApp(options);
  const sessions = new Map([
    ['laptop-token', { tenantId: app.tenant, syncUserId: 'user-a', deviceId: 'laptop' }],
    ['phone-token', { tenantId: app.tenant, syncUserId: 'user-a', deviceId: 'phone' }],
    ['stranger-token', { tenantId: app.other, syncUserId: 'user-b', deviceId: 'pc' }],
  ]);
  const access: DeviceAccess = {
    check: (token) => {
      const session = token === null ? undefined : sessions.get(token);
      return Promise.resolve(session ? { kind: 'granted', session } : { kind: 'denied', reason: 'unauthenticated' });
    },
  };
  const server = buildServer({
    logger: createLogger('silent'), readiness: () => Promise.resolve({ ready: true, failing: [] }), access, trustedProxies: [],
    deviceRoutes: [(scope) => registerAssistantRoutes(scope, {
      turns: app.turns, approvals: app.approvals, bus: app.bus,
      conversations: overrides.conversations ?? app.fx.store.conversations,
      eventStreamLifetimeMs: overrides.eventStreamLifetimeMs ?? 60_000,
    })],
  });
  await server.listen({ host: '127.0.0.1', port: 0 });
  const base = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
  const streams: AbortController[] = [];
  close = async () => {
    for (const s of streams) s.abort();
    await server.close();
  };
  const call = (token: string, method: string, path: string, body?: unknown) => fetch(`${base}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  /** Opens /v1/events and collects what arrives. */
  async function listen(token: string): Promise<DeviceEvent[]> {
    const controller = new AbortController();
    streams.push(controller);
    const response = await fetch(`${base}/v1/events`, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal });
    const events: DeviceEvent[] = [];
    void readEvents(response, (e) => events.push(e as DeviceEvent)).catch(() => {});
    return events;
  }
  return { call, listen, base };
}

async function readEvents(response: Response, onEvent: (event: unknown) => void): Promise<void> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (chunk.startsWith('data: ')) onEvent(JSON.parse(chunk.slice(6)));
    }
  }
}

async function turnEvents(response: Response): Promise<TurnEvent[]> {
  const events: TurnEvent[] = [];
  await readEvents(response, (e) => events.push(e as TurnEvent));
  return events;
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
}

const SEND_SCRIPT = { script: [
  { toolCalls: [{ name: 'email_send', input: { to: 'boss@example.com' } }] },
  { text: ['Письмо ждёт подтверждения.'] },
] };

describe('assistant API', () => {
  it('a decision on the phone closes the card on the laptop; the call runs once', async () => {
    const { call, listen } = await serve(SEND_SCRIPT);
    const laptop = await listen('laptop-token');
    const phone = await listen('phone-token');
    const stranger = await listen('stranger-token');

    const turn = await call('laptop-token', 'POST', '/v1/turns', turnRequest('Отправь начальнику'));
    expect(turn.headers.get('content-type')).toContain('text/event-stream');
    const events = await turnEvents(turn);
    expect(events.map((e) => e.type)).toEqual([
      'turn_started', 'tool_started', 'approval_requested', 'tool_finished', 'text_delta', 'turn_completed',
    ]);
    await until(() => phone.length === 1);
    const card = phone[0]!.approval;
    expect(laptop).toEqual(phone);

    const listed = (await (await call('phone-token', 'GET', '/v1/approvals')).json()) as { id: string }[];
    expect(listed.map((a) => a.id)).toEqual([card.id]);
    const decision = await call('phone-token', 'POST', `/v1/approvals/${card.id}/decision`, { decision: 'approve', payloadHash: card.payloadHash });
    expect(decision.status).toBe(200);
    await until(() => laptop.length === 2);
    expect(laptop.map((e) => `${e.type}:${e.approval.state}`)).toEqual(['approval_requested:proposed', 'approval_updated:approved']);

    app.clock.advance(10_000);
    await app.runTimers();
    await until(() => laptop.length === 3);
    expect(laptop.at(-1)?.approval.state).toBe('done');
    expect(phone).toEqual(laptop);
    expect(app.account.sent).toHaveLength(1);
    expect(stranger).toEqual([]);
    const again = await call('laptop-token', 'POST', `/v1/approvals/${card.id}/decision`, { decision: 'approve', payloadHash: card.payloadHash });
    expect([again.status, await again.json()]).toEqual([409, { error: 'conflict' }]);
  });

  it('lists conversations and their messages for the owner only', async () => {
    const { call } = await serve({ script: [{ text: ['Привет!'] }] });
    const events = await turnEvents(await call('laptop-token', 'POST', '/v1/turns', turnRequest('Привет')));
    const started = events[0] as Extract<TurnEvent, { type: 'turn_started' }>;
    const list = await (await call('phone-token', 'GET', '/v1/conversations')).json();
    expect(list).toEqual([expect.objectContaining({ id: started.conversationId, title: 'Привет' })]);
    const messages = await (await call('phone-token', 'GET', `/v1/conversations/${started.conversationId}/messages`)).json();
    expect((messages as { role: string; text: string }[]).map((m) => [m.role, m.text])).toEqual([['user', 'Привет'], ['assistant', 'Привет!']]);
    expect((await call('stranger-token', 'GET', `/v1/conversations/${started.conversationId}/messages`)).status).toBe(404);
    expect(await (await call('stranger-token', 'GET', '/v1/conversations')).json()).toEqual([]);
  });

  it('answers with codes: auth, contract, repeats, budget', async () => {
    const { call } = await serve({ script: [{ text: ['Ок.'] }, { text: ['Ок.'], usage: { inputTokens: 2_000_000 } }] });
    expect((await call('nobody', 'GET', '/v1/approvals')).status).toBe(401);
    const bad = await call('laptop-token', 'POST', '/v1/turns', { ...turnRequest('Привет'), clientTurnId: 'x' });
    expect([bad.status, await bad.json()]).toEqual([400, { error: 'invalid_request', field: 'clientTurnId' }]);
    const missing = await call('laptop-token', 'POST', '/v1/turns', { clientTurnId: turnRequest('').clientTurnId, text: 'Привет' });
    expect(await missing.json()).toEqual({ error: 'invalid_request', field: 'localTime' });
    const request = turnRequest('Привет');
    await turnEvents(await call('laptop-token', 'POST', '/v1/turns', request));
    const repeat = await call('laptop-token', 'POST', '/v1/turns', request);
    expect([repeat.status, await repeat.json()]).toEqual([409, { error: 'conflict' }]);
    await turnEvents(await call('laptop-token', 'POST', '/v1/turns', turnRequest('Дорогой ответ')));
    const broke = await call('laptop-token', 'POST', '/v1/turns', turnRequest('Ещё'));
    expect([broke.status, await broke.json()]).toEqual([429, { error: 'quota_exceeded' }]);
    expect((await call('laptop-token', 'POST', '/v1/approvals/nope/decision', { decision: 'approve', payloadHash: 'a'.repeat(64) })).status).toBe(404);
    expect((await call('laptop-token', 'POST', '/v1/turns/nope/cancel')).status).toBe(404);
  });

  it('never hands out an error text, and refuses ids that are not canonical', async () => {
    const leaky = new Error('invalid input syntax for type uuid: "Купить хлеб"');
    const { call, base } = await serve({ script: [] }, {
      conversations: { list: () => Promise.reject(leaky), messages: () => Promise.reject(leaky) },
    });
    const broken = await call('laptop-token', 'GET', '/v1/conversations');
    expect([broken.status, await broken.text()]).toEqual([500, '{"error":"internal"}']);
    const upper = turnRequest('Привет');
    const shouting = await call('laptop-token', 'POST', '/v1/turns', { ...upper, clientTurnId: upper.clientTurnId.toUpperCase() });
    expect([shouting.status, await shouting.json()]).toEqual([400, { error: 'invalid_request', field: 'clientTurnId' }]);
    const urn = await call('laptop-token', 'POST', '/v1/turns', turnRequest('Привет', { conversationId: `urn:uuid:${upper.clientTurnId}` }));
    expect([urn.status, await urn.json()]).toEqual([400, { error: 'invalid_request', field: 'conversationId' }]);
    for (const path of ['/v1/conversations/not-an-id/messages', `/v1/approvals/${upper.clientTurnId.toUpperCase()}/cancel`, '/v1/turns/x/cancel']) {
      const method = path.endsWith('/messages') ? 'GET' : 'POST';
      const response = await call('laptop-token', method, path);
      expect([path, response.status, await response.json()]).toEqual([path, 404, { error: 'not_found' }]);
    }
    const garbled = await fetch(`${base}/v1/turns`, {
      method: 'POST', headers: { authorization: 'Bearer laptop-token', 'content-type': 'application/json' }, body: '{"text": ',
    });
    expect([garbled.status, await garbled.json()]).toEqual([400, { error: 'invalid_request' }]);
  });

  it('ends an event stream at its lifetime and caps the streams of one account', async () => {
    const { call, base } = await serve({ script: [] }, { eventStreamLifetimeMs: 50 });
    const response = await fetch(`${base}/v1/events`, { headers: { authorization: 'Bearer laptop-token' } });
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(''); // the server closed it; the client reconnects
    const held: AbortController[] = [];
    try {
      for (let i = 0; i < 20; i += 1) {
        const controller = new AbortController();
        held.push(controller);
        const open = await fetch(`${base}/v1/events`, { headers: { authorization: 'Bearer phone-token' }, signal: controller.signal });
        expect(open.status).toBe(200);
      }
      const extra = await call('phone-token', 'GET', '/v1/events');
      expect([extra.status, await extra.json()]).toEqual([429, { error: 'rate_limited' }]);
    } finally {
      for (const controller of held) controller.abort();
    }
  });
});
