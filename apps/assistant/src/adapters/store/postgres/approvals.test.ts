// ApprovalStore: one contract for both implementations (compare-and-set, open list,
// tenant isolation), plus what only PostgreSQL can show: content is sealed at rest and
// row-level security holds without the repository's own filter.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStoreFixture, type StoreFixture } from '../../../../test/support/store.ts';
import type { TenantId } from '../../../domain/tenant.ts';
import type { ApprovalStore, NewApproval } from '../../../ports/approvals.ts';
import { MemoryApprovalStore } from '../memory/approvals.ts';
import { withTenant } from './database.ts';

const T0 = new Date('2026-12-17T07:00:00.000Z');

function card(patch: Partial<NewApproval> = {}): NewApproval {
  return {
    conversationId: 'conv-1', turnId: 'turn-1', tool: 'email_send', riskClass: 'outbound', origin: 'inbound', channel: 'text',
    payload: '{"body":"секретная цифра 4242","to":"boss@example.com"}', payloadHash: 'c'.repeat(64),
    preview: 'email_send\nbody: секретная цифра 4242\nto: boss@example.com', createdAt: T0,
    expiresAt: new Date(T0.getTime() + 60_000), ...patch,
  };
}

type Subject = { store: ApprovalStore; a: TenantId; b: TenantId; close(): Promise<void> };

const SUBJECTS: Record<string, () => Promise<Subject>> = {
  memory: () => Promise.resolve({
    store: new MemoryApprovalStore(),
    a: '0193a7c2-5b1e-7c3d-9f00-00000000000a' as TenantId,
    b: '0193a7c2-5b1e-7c3d-9f00-00000000000b' as TenantId,
    close: () => Promise.resolve(),
  }),
  postgres: async () => {
    const fx = await createStoreFixture();
    const a = await fx.store.tenants.ensure('user-a');
    const b = await fx.store.tenants.ensure('user-b');
    return { store: fx.store.approvals, a: a.id, b: b.id, close: () => fx.db.close() };
  },
};

describe.each(Object.keys(SUBJECTS))('approval store (%s)', (kind) => {
  let s: Subject;
  beforeEach(async () => { s = await SUBJECTS[kind]!(); });
  afterEach(() => s.close());

  it('stores a card as proposed and reads it back whole', async () => {
    const created = await s.store.create(s.a, card());
    expect(created).toMatchObject({ ...card(), state: 'proposed', executeAfter: null, decidedAt: null, outcome: null });
    expect(await s.store.get(s.a, created.id)).toEqual(created);
    expect(await s.store.get(s.a, 'not-a-uuid')).toBeNull();
  });

  it('moves the state only from the expected one', async () => {
    const { id } = await s.store.create(s.a, card());
    const executeAfter = new Date(T0.getTime() + 10_000);
    expect(await s.store.update(s.a, id, 'proposed', { state: 'approved', executeAfter, decidedAt: T0 })).toBe(true);
    expect(await s.store.update(s.a, id, 'proposed', { state: 'rejected' })).toBe(false);
    expect(await s.store.update(s.a, id, 'approved', { state: 'executing' })).toBe(true);
    expect(await s.store.update(s.a, id, 'approved', { state: 'executing' })).toBe(false);
    expect(await s.store.update(s.a, id, 'executing', { state: 'done', finishedAt: T0, outcome: 'ok' })).toBe(true);
    expect(await s.store.get(s.a, id)).toMatchObject({ state: 'done', executeAfter, decidedAt: T0, finishedAt: T0, outcome: 'ok' });
  });

  it('lists only cards still open, oldest first', async () => {
    const later = await s.store.create(s.a, card({ createdAt: new Date(T0.getTime() + 1_000) }));
    const first = await s.store.create(s.a, card());
    const closed = await s.store.create(s.a, card());
    await s.store.update(s.a, closed.id, 'proposed', { state: 'rejected' });
    await s.store.update(s.a, later.id, 'proposed', { state: 'approved' });
    expect((await s.store.listOpen(s.a, 10)).map((c) => c.id)).toEqual([first.id, later.id]);
    expect(await s.store.listOpen(s.a, 1)).toHaveLength(1);
  });

  it('tenant B neither sees nor moves tenant A’s card', async () => {
    const { id } = await s.store.create(s.a, card());
    expect(await s.store.get(s.b, id)).toBeNull();
    expect(await s.store.update(s.b, id, 'proposed', { state: 'approved' })).toBe(false);
    expect(await s.store.listOpen(s.b, 10)).toEqual([]);
    expect((await s.store.get(s.a, id))?.state).toBe('proposed');
  });
});

describe('approval store on PostgreSQL', () => {
  let fx: StoreFixture;
  beforeEach(async () => { fx = await createStoreFixture(); });
  afterEach(() => fx.db.close());

  it('keeps payload and card text sealed at rest', async () => {
    const a = await fx.store.tenants.ensure('user-a');
    await fx.store.approvals.create(a.id, card());
    const rows = await fx.db.transaction((client) =>
      client.query<{ dump: string }>("SELECT encode(payload, 'escape') || encode(preview, 'escape') || payload_hash AS dump FROM approvals"),
    );
    const dump = rows.map((r) => r.dump).join('\n');
    expect(dump).not.toContain('4242');
    expect(dump).not.toContain('boss@example.com');
  });

  it('row-level security hides and protects other tenants’ cards', async () => {
    const a = await fx.store.tenants.ensure('user-a');
    const b = await fx.store.tenants.ensure('user-b');
    const { id } = await fx.store.approvals.create(a.id, card());
    const seen = await withTenant(fx.db, b.id, (client) => client.query('SELECT id FROM approvals'));
    expect(seen).toEqual([]);
    const moved = await withTenant(fx.db, b.id, (client) => client.query("UPDATE approvals SET state = 'approved' RETURNING id"));
    expect(moved).toEqual([]);
    const deleted = withTenant(fx.db, a.id, (client) => client.query('DELETE FROM approvals WHERE id = $1', [id]));
    await expect(deleted).rejects.toThrow();
  });
});
