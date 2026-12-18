// AS-F3 acceptance: tenant A never sees, changes or decrypts tenant B's data.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStoreFixture, type StoreFixture } from '../../../../test/support/store.ts';
import type { Tenant } from '../../../ports/tenants.ts';
import { DecryptionError } from '../../crypto/aead.ts';
import { withTenant } from './database.ts';
import { FieldCipher } from './fieldCipher.ts';
import { TenantKeys } from './tenantKeys.ts';

const llmCall = {
  kind: 'llm', provider: 'anthropic', model: 'm', inputTokens: 10, outputTokens: 5,
  cacheReadTokens: 0, cacheWriteTokens: 0, audioMs: 0,
} as const;

describe('tenant isolation', () => {
  let fx: StoreFixture;
  let a: Tenant;
  let b: Tenant;

  beforeEach(async () => {
    fx = await createStoreFixture();
    a = await fx.store.tenants.ensure('user-a');
    b = await fx.store.tenants.ensure('user-b');
    await fx.store.auditLog.record(a.id, { actor: 'user', action: 'planner.move_item', outcome: 'ok', details: 'A: встреча с врачом' });
    await fx.store.auditLog.record(b.id, { actor: 'user', action: 'planner.move_item', outcome: 'ok', details: 'B: секрет' });
    await fx.store.usageLedger.record(a.id, llmCall, new Date());
    await fx.store.usageLedger.record(b.id, { ...llmCall, inputTokens: 1000 }, new Date());
  });

  afterEach(() => fx.db.close());

  it('repositories return only the tenant’s own rows', async () => {
    const auditA = await fx.store.auditLog.recent(a.id, 10);
    expect(auditA.map((r) => r.details)).toEqual(['A: встреча с врачом']);
    const usageA = await fx.store.usageLedger.totalsSince(a.id, new Date(0));
    expect(usageA).toEqual([{ ...llmCall, calls: 1 }]);
  });

  it('row-level security hides other tenants even from a query without a tenant filter', async () => {
    const rows = await withTenant(fx.db, a.id, (client) =>
      client.query<{ tenant_id: string }>('SELECT tenant_id::text AS tenant_id FROM audit_log'),
    );
    expect(rows.map((r) => r.tenant_id)).toEqual([a.id]);
    const keys = await withTenant(fx.db, a.id, (client) => client.query('SELECT tenant_id FROM tenant_keys'));
    expect(keys).toHaveLength(1);
  });

  it('row-level security refuses writing a row for another tenant', async () => {
    const write = withTenant(fx.db, a.id, (client) =>
      client.query("INSERT INTO audit_log (tenant_id, actor, action, outcome) VALUES ($1, 'user', 'x', 'ok')", [b.id]),
    );
    await expect(write).rejects.toThrow();
  });

  it('the tenant role without a tenant set sees nothing', async () => {
    const rows = await fx.db.transaction(async (client) => {
      await client.exec('SET LOCAL ROLE assistant_tenant');
      return client.query('SELECT * FROM audit_log');
    });
    expect(rows).toEqual([]);
  });

  it('a value sealed for one tenant does not open as another tenant', async () => {
    const cipher = new FieldCipher(new TenantKeys(fx.keyring));
    const sealed = await withTenant(fx.db, a.id, (client) => cipher.seal(client, a.id, 'audit_log.details', 'A only'));
    const asB = withTenant(fx.db, b.id, (client) => cipher.open(client, b.id, 'audit_log.details', sealed));
    await expect(asB).rejects.toBeInstanceOf(DecryptionError);
    const otherColumn = withTenant(fx.db, a.id, (client) => cipher.open(client, a.id, 'other.column', sealed));
    await expect(otherColumn).rejects.toBeInstanceOf(DecryptionError);
  });

  it('ensure is idempotent per account', async () => {
    const again = await fx.store.tenants.ensure('user-a');
    expect(again.id).toBe(a.id);
    expect(await fx.store.tenants.findBySyncUserId('user-b')).toEqual(b);
    expect(await fx.store.tenants.findBySyncUserId('nobody')).toBeNull();
  });
});
