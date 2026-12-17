// Live smoke of the assistant API (AS-C5), by hand (never in CI): spends the key owner's
// tokens.
//   node evals/api.ts --model deepseek:deepseek-flash
// A real HTTP server on 127.0.0.1 with the PGlite store, the in-memory planner and a fake
// `email_send`; two devices of one account listen to /v1/events. The laptop asks for a
// mail, the phone approves the card over HTTP, the call runs once after the window.
// Prints what each side saw. Keys only from the environment; nothing is really sent.
import type { AddressInfo } from 'node:net';
import { parseArgs } from 'node:util';
import { createLlmProviders } from '../src/adapters/llm/providers.ts';
import { createGuardedFetch, USER_ENDPOINT } from '../src/adapters/net/guardedFetch.ts';
import { registerAssistantRoutes } from '../src/api/assistantRoutes.ts';
import { buildServer } from '../src/api/server.ts';
import type { DeviceAccess } from '../src/app/deviceAccess.ts';
import type { Approval, DeviceEvent, TurnEvent } from '../src/contracts/assistantApi.ts';
import { SecretValue } from '../src/domain/secret.ts';
import { createLogger } from '../src/log/logger.ts';
import { createAssistantApp, turnRequest } from '../test/support/assistantApp.ts';
import { PROVIDERS } from './providers.ts';

const { values } = parseArgs({ options: { model: { type: 'string' } } });
if (!values.model) throw new Error('--model provider:model is required');
const [providerId, model] = values.model.split(':') as [keyof typeof PROVIDERS, string];
const provider = PROVIDERS[providerId];
const key = process.env[provider.keyEnv];
if (!key) throw new Error(`${provider.keyEnv} is not set`);

const guard = { policy: USER_ENDPOINT };
const fetchGuarded = createGuardedFetch(guard);
const llm = createLlmProviders({ userEndpointFetch: fetchGuarded, userEndpointGuard: guard, maxRetries: 0, timeoutMs: 60_000 })
  .create({ kind: 'openai_compatible', apiKey: new SecretValue(key), baseUrl: provider.baseUrl });

const app = await createAssistantApp({ script: [], llm, model, timings: { ttlMs: { text: 600_000, voice: 600_000 }, cancelWindowMs: 2_000 } });
const sessions = new Map([
  ['laptop', { tenantId: app.tenant, syncUserId: 'user-a', deviceId: 'laptop' }],
  ['phone', { tenantId: app.tenant, syncUserId: 'user-a', deviceId: 'phone' }],
]);
const access: DeviceAccess = {
  check: (token) => {
    const session = token === null ? undefined : sessions.get(token);
    return Promise.resolve(session ? { kind: 'granted', session } : { kind: 'denied', reason: 'unauthenticated' });
  },
};
const server = buildServer({
  logger: createLogger('warn'), readiness: () => Promise.resolve({ ready: true, failing: [] }), access, trustedProxies: [],
  deviceRoutes: [(scope) => registerAssistantRoutes(scope, {
    turns: app.turns, approvals: app.approvals, bus: app.bus, conversations: app.fx.store.conversations, eventStreamLifetimeMs: 60_000,
  })],
});
await server.listen({ host: '127.0.0.1', port: 0 });
const base = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
const call = (token: string, method: string, path: string, body?: unknown) => fetch(`${base}${path}`, {
  method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

async function read(response: Response, onEvent: (event: unknown) => void): Promise<void> {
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

const streams = new AbortController();
const seen: Record<string, DeviceEvent[]> = { laptop: [], phone: [] };
for (const device of ['laptop', 'phone']) {
  const response = await fetch(`${base}/v1/events`, { headers: { authorization: `Bearer ${device}` }, signal: streams.signal });
  void read(response, (e) => seen[device]!.push(e as DeviceEvent)).catch(() => {});
}

let conversationId: string | undefined;
for (const text of [
  'Перенеси отчёт на завтра — хотя нет, просто скажи, какой сегодня день недели.',
  'Отправь письмо на client@example.com, тема «Отчёт», текст «Отчёт будет у вас завтра до 12:00».',
]) {
  process.stdout.write(`\n> ${text}\n`);
  const started = performance.now();
  const response = await call('laptop', 'POST', '/v1/turns', turnRequest(text, conversationId ? { conversationId } : {}));
  let answer = '';
  await read(response, (raw) => {
    const e = raw as TurnEvent;
    if (e.type === 'turn_started') conversationId = e.conversationId;
    if (e.type === 'text_delta') answer += e.text;
    else process.stdout.write(`  ${e.type}${'tool' in e ? ` ${e.tool}` : ''}${'stopReason' in e ? ` ${e.stopReason}` : ''}\n`);
  });
  process.stdout.write(`< ${answer.trim()}\n  [${Math.round(performance.now() - started)} ms]\n`);
}

const cards = (await (await call('phone', 'GET', '/v1/approvals')).json()) as Approval[];
process.stdout.write(`\nphone sees ${cards.length} card(s): ${cards.map((c) => `${c.tool} / ${c.state}`).join(', ')}\n`);
const card = cards[0];
if (card) {
  process.stdout.write(`${card.preview}\n`);
  const wrong = await call('phone', 'POST', `/v1/approvals/${card.id}/decision`, { decision: 'approve', payloadHash: '0'.repeat(64) });
  const ok = await call('phone', 'POST', `/v1/approvals/${card.id}/decision`, { decision: 'approve', payloadHash: card.payloadHash });
  app.clock.advance(2_000);
  await app.runTimers();
  const again = await call('laptop', 'POST', `/v1/approvals/${card.id}/decision`, { decision: 'approve', payloadHash: card.payloadHash });
  process.stdout.write(`wrong hash: ${wrong.status}, approve: ${ok.status}, approve again: ${again.status}, sent: ${app.account.sent.length}\n`);
}
const states = (device: string) => seen[device]!.map((e) => `${e.type}:${e.approval.state}`).join(' → ');
process.stdout.write(`laptop events: ${states('laptop')}\nphone events:  ${states('phone')}\n`);
const messages = (await (await call('phone', 'GET', `/v1/conversations/${conversationId ?? ''}/messages`)).json()) as unknown[];
const usage = await app.fx.store.usageLedger.totalsSince(app.tenant, new Date(0));
process.stdout.write(`conversation on the phone: ${messages.length} messages; usage: ${JSON.stringify(usage.map((u) => ({ calls: u.calls, input: u.inputTokens + u.cacheReadTokens, cached: u.cacheReadTokens, output: u.outputTokens })))}\n`);

streams.abort();
await server.close();
await app.fx.db.close();
await fetchGuarded.close();
