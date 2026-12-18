// The approval feed (AS-C5): every device hears about every card, an approved call runs
// after the cancel window, once, also after a restart.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssistantApp, turnRequest, type AssistantApp } from '../../test/support/assistantApp.ts';
import type { DeviceEvent } from '../contracts/assistantApi.ts';
import { DEFAULT_RUN_LIMITS } from '../domain/runLimits.ts';
import { ApprovalFeed } from './approvalFeed.ts';

let app: AssistantApp;
afterEach(() => app.fx.db.close());

const SEND = [
  { toolCalls: [{ name: 'email_send', input: { to: 'boss@example.com' } }] },
  { text: ['Письмо ждёт подтверждения.'] },
];

async function cardFromTurn() {
  app = await createAssistantApp({ script: SEND });
  const phone: DeviceEvent[] = [];
  const laptop: DeviceEvent[] = [];
  app.bus.subscribe(app.tenant, (e) => phone.push(e));
  app.bus.subscribe(app.tenant, (e) => laptop.push(e));
  const stranger: DeviceEvent[] = [];
  app.bus.subscribe(app.other, (e) => stranger.push(e));
  const turn = await app.turns.start(app.tenant, turnRequest('Отправь начальнику'));
  if (typeof turn === 'string') throw new Error(turn);
  await turn.run(() => {});
  const [card] = await app.approvals.list(app.tenant, 10);
  if (!card) throw new Error('no card');
  return { card, phone, laptop, stranger };
}

const states = (events: DeviceEvent[]) => events.map((e) => `${e.type}:${e.approval.state}`);

describe('approval feed', () => {
  it('a decision on one device reaches all of them; the call runs after the window, once', async () => {
    const { card, phone, laptop, stranger } = await cardFromTurn();
    expect(states(laptop)).toEqual(['approval_requested:proposed']);
    const decided = await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    expect(decided).toMatchObject({ ok: true });
    expect(app.timers.map((t) => t.ms)).toEqual([10_000]);
    expect(app.account.sent).toEqual([]);
    app.clock.advance(10_000);
    await app.runTimers();
    expect(app.account.sent).toEqual([{ input: { to: 'boss@example.com' }, options: { idempotencyKey: card.id } }]);
    expect(states(phone)).toEqual(['approval_requested:proposed', 'approval_updated:approved', 'approval_updated:done']);
    expect(laptop).toEqual(phone);
    expect(stranger).toEqual([]);
    expect(await app.approvals.list(app.tenant, 10)).toEqual([]);
  });

  it('"stop" inside the window: the timer fires and nothing is sent', async () => {
    const { card, laptop } = await cardFromTurn();
    await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.clock.advance(3_000);
    expect(await app.approvals.cancel(app.tenant, card.id)).toMatchObject({ ok: true });
    app.clock.advance(10_000);
    await app.runTimers();
    expect(app.account.sent).toEqual([]);
    expect(states(laptop)).toEqual(['approval_requested:proposed', 'approval_updated:approved', 'approval_updated:cancelled']);
  });

  it('after a restart an approved card runs from the store; a second feed does not send again', async () => {
    const { card } = await cardFromTurn();
    await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.timers.splice(0); // the process stopped: its timer is gone
    const restarted = new ApprovalFeed({
      store: app.fx.store.approvals, audit: app.fx.store.auditLog, sha256Hex: (await import('../adapters/crypto/digest.ts')).sha256Hex,
      now: () => app.clock.now, tools: () => app.account, bus: app.bus,
      setTimer: (run, ms) => void app.timers.push({ run, ms }), onError: (err) => void app.errors.push(err),
    });
    const { unfinishedApprovals } = await import('../adapters/store/postgres/maintenance.ts');
    await restarted.resume(await unfinishedApprovals(app.fx.db));
    await restarted.resume(await unfinishedApprovals(app.fx.db));
    expect(app.timers).toHaveLength(1);
    app.clock.advance(10_000);
    await app.runTimers();
    await app.approvals.resume([{ tenantId: app.tenant, id: card.id }]);
    await app.runTimers();
    expect(app.account.sent).toHaveLength(1);
    expect(app.errors).toEqual([]);
  });

  it('a card past its life leaves the list as expired, and devices hear about a late decision', async () => {
    const { card, laptop } = await cardFromTurn();
    app.clock.advance(24 * 60 * 60_000);
    expect(await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash }))
      .toEqual({ ok: false, refusal: 'expired' });
    expect(states(laptop).at(-1)).toBe('approval_updated:expired');
    expect(await app.approvals.list(app.tenant, 10)).toEqual([]);
  });

  it('a timer that fires early waits again instead of dropping the card', async () => {
    const { card, laptop } = await cardFromTurn();
    await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.clock.advance(9_995); // the timer runs 5 ms before the wall clock says so
    await app.runTimers();
    expect(app.account.sent).toEqual([]);
    expect(app.timers.map((t) => t.ms)).toEqual([5]);
    app.clock.advance(5);
    await app.runTimers();
    expect(app.account.sent).toHaveLength(1);
    expect(states(laptop).at(-1)).toBe('approval_updated:done');
  });

  it('a card cut off mid-call by a restart ends as failed and is not sent again', async () => {
    const { card, laptop } = await cardFromTurn();
    await app.approvals.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.timers.splice(0);
    app.clock.advance(10_000);
    expect(await app.fx.store.approvals.update(app.tenant, card.id, 'approved', { state: 'executing' })).toBe(true);
    const { unfinishedApprovals } = await import('../adapters/store/postgres/maintenance.ts');
    await app.approvals.resume(await unfinishedApprovals(app.fx.db));
    expect(await app.fx.store.approvals.get(app.tenant, card.id)).toMatchObject({ state: 'failed', outcome: 'interrupted' });
    expect(states(laptop).at(-1)).toBe('approval_updated:failed');
    expect(app.timers).toEqual([]);
    expect(app.account.sent).toEqual([]);
  });

  it('a failed audit write after a change is reported and the card keeps moving', async () => {
    const { card } = await cardFromTurn();
    const auditErrors: string[] = [];
    const audit = {
      recent: app.fx.store.auditLog.recent.bind(app.fx.store.auditLog),
      record: (tenantId: Parameters<typeof app.fx.store.auditLog.record>[0], entry: Parameters<typeof app.fx.store.auditLog.record>[1]) =>
        entry.action === 'approval.start' ? Promise.reject(new Error('audit down')) : app.fx.store.auditLog.record(tenantId, entry),
    };
    const feed = new ApprovalFeed({
      store: app.fx.store.approvals, audit, sha256Hex: (await import('../adapters/crypto/digest.ts')).sha256Hex,
      now: () => app.clock.now, tools: () => app.account, bus: app.bus,
      setTimer: (run, ms) => void app.timers.push({ run, ms }), onError: (err) => void app.errors.push(err),
      onAuditError: (_err, id) => void auditErrors.push(id),
    });
    await feed.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.clock.advance(10_000);
    await app.runTimers();
    expect(app.account.sent).toHaveLength(1);
    expect(await app.fx.store.approvals.get(app.tenant, card.id)).toMatchObject({ state: 'done' });
    expect(auditErrors).toEqual([card.id]);
    expect(app.errors).toEqual([]);
  });

  it('a call over the tool time limit ends as timeout, not as cancelled', async () => {
    const { card } = await cardFromTurn();
    const hanging = { ...app.account, descriptors: () => app.account.descriptors(), validate: () => true,
      call: (_tool: string, _input: unknown, signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      }) };
    const feed = new ApprovalFeed({
      store: app.fx.store.approvals, audit: app.fx.store.auditLog, sha256Hex: (await import('../adapters/crypto/digest.ts')).sha256Hex,
      now: () => app.clock.now, tools: () => hanging, bus: app.bus, limits: { ...DEFAULT_RUN_LIMITS, otherToolMs: 20 },
      setTimer: (run, ms) => void app.timers.push({ run, ms }), onError: (err) => void app.errors.push(err),
    });
    await feed.decide(app.tenant, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    app.clock.advance(10_000);
    await app.runTimers();
    await vi.waitFor(async () => expect(await app.fx.store.approvals.get(app.tenant, card.id)).toMatchObject({ state: 'failed', outcome: 'timeout' }));
  });

  it('another tenant cannot decide the card', async () => {
    const { card } = await cardFromTurn();
    expect(await app.approvals.decide(app.other, card.id, { decision: 'approve', payloadHash: card.payloadHash }))
      .toEqual({ ok: false, refusal: 'not_found' });
    expect(app.timers).toEqual([]);
  });
});
