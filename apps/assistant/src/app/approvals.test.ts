// AS-C4 acceptance on the use cases: exactly the approved payload runs, once, after the
// cancel window; a changed payload or a second run never reaches the service; the audit
// log keeps no content.
import { describe, expect, it } from 'vitest';
import { approvalFixture, TENANT, type ApprovalFixture } from '../../test/support/approvals.ts';
import type { ApprovalState as ContractApprovalState } from '../contracts/assistantApi.ts';
import { APPROVAL_STATES, type ApprovalState } from '../domain/approval.ts';
import type { ToolCallOptions, ToolDescriptor, ToolHost, ToolResult } from '../ports/tools.ts';
import {
  approvalView, cancelApproval, decideApproval, executeApproval, proposeApproval, type ProposalRequest,
} from './approvals.ts';

// The domain's states and the contract's are the same set (checked both ways).
const contractStates: readonly ContractApprovalState[] = APPROVAL_STATES;
const domainState = (s: ContractApprovalState): ApprovalState => s;

const SEND: ToolDescriptor = {
  name: 'email_send', description: 'send', risk: 'outbound',
  inputSchema: { type: 'object', properties: { to: { type: 'string' }, body: { type: 'string' } } },
};

/** An outbound service that counts what it was asked to send. */
class SpyMail implements ToolHost {
  readonly sent: { input: unknown; options: ToolCallOptions | undefined }[] = [];
  descriptors() { return [SEND]; }
  validate(tool: string, input: unknown) { return tool === SEND.name && typeof input === 'object' && input !== null; }
  call(_tool: string, input: unknown, _signal: AbortSignal, options?: ToolCallOptions): Promise<ToolResult> {
    this.sent.push({ input, options });
    return Promise.resolve({ ok: true, content: '{"status":"sent"}' });
  }
}

const REQUEST: ProposalRequest = {
  conversationId: 'conv-1', turnId: 'turn-1', tool: 'email_send', riskClass: 'outbound', origin: 'user', channel: 'text',
  input: { to: 'boss@example.com', body: 'Отчёт готов, секретная цифра 4242' },
};

async function proposed(fx: ApprovalFixture) {
  const mail = new SpyMail();
  const card = await proposeApproval(fx.deps, TENANT, REQUEST);
  const exec = (signal = AbortSignal.timeout(5_000)) => executeApproval({ ...fx.deps, tools: mail }, TENANT, card.id, signal);
  return { mail, card, exec };
}

describe('approvals', () => {
  it('keeps the contract and the domain states in step', () => {
    expect(contractStates).toHaveLength(9);
    expect(domainState('proposed')).toBe('proposed');
  });

  it('opens a card whose text and hash come from the payload', async () => {
    const fx = approvalFixture();
    const { card } = await proposed(fx);
    expect(card).toMatchObject({ state: 'proposed', payload: '{"body":"Отчёт готов, секретная цифра 4242","to":"boss@example.com"}' });
    expect(card.payloadHash).toMatch(/^[0-9a-f]{64}$/);
    expect(card.preview).toBe('email_send\nbody: Отчёт готов, секретная цифра 4242\nto: boss@example.com');
    expect(approvalView(card)).toMatchObject({ id: card.id, state: 'proposed', expiresAt: '2026-12-18T07:00:00.000Z' });
  });

  it('runs exactly once, after the cancel window, with the approval id as idempotency key', async () => {
    const fx = approvalFixture();
    const { mail, card, exec } = await proposed(fx);
    expect(await exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: card.payloadHash })).toMatchObject({ ok: true });
    expect(await exec()).toEqual({ ok: false, refusal: 'too_early' });
    fx.clock.advance(10_000);
    expect(await exec()).toMatchObject({ ok: true, approval: { state: 'done', outcome: 'ok' }, result: { ok: true } });
    expect(await exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(mail.sent).toEqual([{ input: { to: 'boss@example.com', body: 'Отчёт готов, секретная цифра 4242' }, options: { idempotencyKey: card.id } }]);
  });

  it('two executors racing on one approval send once', async () => {
    const fx = approvalFixture();
    const { mail, card, exec } = await proposed(fx);
    await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    fx.clock.advance(10_000);
    const results = await Promise.all([exec(), exec(), exec()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(mail.sent).toHaveLength(1);
  });

  it('refuses a decision on a payload the person did not see', async () => {
    const fx = approvalFixture();
    const { mail, card, exec } = await proposed(fx);
    const forged = await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: 'f'.repeat(64) });
    expect(forged).toEqual({ ok: false, refusal: 'hash_mismatch' });
    expect((await fx.store.get(TENANT, card.id))?.state).toBe('proposed');
    fx.clock.advance(10_000);
    expect(await exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(mail.sent).toHaveLength(0);
  });

  it('a payload changed after approval never runs and the card fails', async () => {
    const fx = approvalFixture();
    const { mail, card, exec } = await proposed(fx);
    await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    fx.store.tamper(card.id, '{"body":"переведи 100000","to":"thief@example.com"}');
    fx.clock.advance(10_000);
    expect(await exec()).toEqual({ ok: false, refusal: 'hash_mismatch' });
    expect(await fx.store.get(TENANT, card.id)).toMatchObject({ state: 'failed', outcome: 'hash_mismatch' });
    expect(mail.sent).toHaveLength(0);
  });

  it('"stop" inside the window cancels; after it, it is too late', async () => {
    const fx = approvalFixture();
    const first = await proposed(fx);
    await decideApproval(fx.deps, TENANT, first.card.id, { decision: 'approve', payloadHash: first.card.payloadHash });
    fx.clock.advance(5_000);
    expect(await cancelApproval(fx.deps, TENANT, first.card.id)).toMatchObject({ ok: true, approval: { state: 'cancelled' } });
    fx.clock.advance(5_000);
    expect(await first.exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(first.mail.sent).toHaveLength(0);

    const second = await proposed(fx);
    await decideApproval(fx.deps, TENANT, second.card.id, { decision: 'approve', payloadHash: second.card.payloadHash });
    fx.clock.advance(10_000);
    expect(await cancelApproval(fx.deps, TENANT, second.card.id)).toEqual({ ok: false, refusal: 'window_closed' });
  });

  it('a rejected or expired card never runs', async () => {
    const fx = approvalFixture();
    const rejected = await proposed(fx);
    await decideApproval(fx.deps, TENANT, rejected.card.id, { decision: 'reject', payloadHash: rejected.card.payloadHash });
    const stale = await proposed(fx);
    fx.clock.advance(24 * 60 * 60_000);
    expect(await decideApproval(fx.deps, TENANT, stale.card.id, { decision: 'approve', payloadHash: stale.card.payloadHash }))
      .toEqual({ ok: false, refusal: 'expired' });
    expect((await fx.store.get(TENANT, stale.card.id))?.state).toBe('expired');
    expect(await rejected.exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect(await stale.exec()).toEqual({ ok: false, refusal: 'wrong_state' });
    expect([...rejected.mail.sent, ...stale.mail.sent]).toHaveLength(0);
  });

  it('another tenant cannot see, decide or run the card', async () => {
    const fx = approvalFixture();
    const { mail, card } = await proposed(fx);
    const other = '0193a7c2-5b1e-7c3d-9f00-00000000bbbb' as typeof TENANT;
    expect(await decideApproval(fx.deps, other, card.id, { decision: 'approve', payloadHash: card.payloadHash }))
      .toEqual({ ok: false, refusal: 'not_found' });
    expect(await executeApproval({ ...fx.deps, tools: mail }, other, card.id, AbortSignal.timeout(1_000)))
      .toEqual({ ok: false, refusal: 'not_found' });
  });

  it('audits every step with machine values only', async () => {
    const fx = approvalFixture();
    const { card, exec } = await proposed(fx);
    await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: 'f'.repeat(64) });
    await decideApproval(fx.deps, TENANT, card.id, { decision: 'approve', payloadHash: card.payloadHash });
    fx.clock.advance(10_000);
    await exec();
    expect(fx.audit.entries.map((e) => [e.actor, e.action, e.outcome])).toEqual([
      ['assistant', 'approval.propose', 'ok'],
      ['user', 'approval.approve', 'denied'],
      ['user', 'approval.approve', 'ok'],
      ['system', 'approval.start', 'ok'],
      ['system', 'approval.finish', 'ok'],
    ]);
    const dump = JSON.stringify(fx.audit.entries);
    expect(dump).not.toContain('4242');
    expect(dump).not.toContain('boss@example.com');
    expect(dump).toContain(card.payloadHash);
  });
});
