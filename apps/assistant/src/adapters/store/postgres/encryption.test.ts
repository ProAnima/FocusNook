// AS-F3 acceptance: a database dump without the master key reveals no content,
// and master key rotation keeps every tenant's data readable.
import { afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../../test/support/database.ts';
import { createStoreFixture, freshKeyring, keyringOf, type StoreFixture } from '../../../../test/support/store.ts';
import { DecryptionError, generateKey, open } from '../../crypto/aead.ts';
import { MasterKeyMissingError } from '../../crypto/masterKeys.ts';
import { asBytes, type Database } from './database.ts';
import { createPostgresStore, rewrapTenantKeys } from './index.ts';

const SECRET = 'Встреча с Иваном Петровым, пароль от сейфа 4711';

/** Every row of every table in the schema, bytea as hex, as one string. */
async function dumpAll(db: Database): Promise<string> {
  return db.transaction(async (client) => {
    const tables = await client.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    );
    const parts: string[] = [];
    for (const { name } of tables) {
      const rows = await client.query<{ row: string }>(`SELECT row_to_json(t)::text AS row FROM ${name} t`);
      parts.push(...rows.map((r) => r.row));
    }
    return parts.join('\n');
  });
}

function hex(value: string | Uint8Array): string {
  return Buffer.from(value).toString('hex');
}

describe('encryption at rest', () => {
  let fx: StoreFixture | undefined;
  let db: Database | undefined;
  afterEach(async () => {
    await fx?.db.close();
    await db?.close();
    fx = undefined;
    db = undefined;
  });

  it('a dump shows neither the content nor the tenant data key', async () => {
    fx = await createStoreFixture();
    const tenant = await fx.store.tenants.ensure('user-a');
    await fx.store.auditLog.record(tenant.id, { actor: 'assistant', action: 'mail.send', outcome: 'ok', details: SECRET });

    const dump = await dumpAll(fx.db);
    expect(dump).not.toContain(SECRET);
    expect(dump).not.toContain('Ивано');
    expect(dump).not.toContain(hex('Ивано'));

    const keyRow = await fx.db.transaction((client) =>
      client.query<{ wrapped_key: unknown; master_key_id: string }>('SELECT wrapped_key, master_key_id FROM tenant_keys'),
    );
    const wrapped = asBytes(keyRow[0]?.wrapped_key);
    const aad = `focusnook-assistant/tenant-key/v1|${tenant.id}|1|${keyRow[0]?.master_key_id ?? ''}`;
    const dataKey = open(fx.keyring.key(fx.keyring.activeId), wrapped, aad);
    expect(dump).not.toContain(hex(dataKey));
  });

  it('without the master key the content cannot be read', async () => {
    fx = await createStoreFixture(keyringOf({ k1: generateKey() }, 'k1'));
    const tenant = await fx.store.tenants.ensure('user-a');
    await fx.store.auditLog.record(tenant.id, { actor: 'user', action: 'note', outcome: 'ok', details: SECRET });

    const attacker = createPostgresStore(fx.db, keyringOf({ k1: generateKey() }, 'k1'));
    await expect(attacker.auditLog.recent(tenant.id, 10)).rejects.toBeInstanceOf(DecryptionError);
    const noKey = createPostgresStore(fx.db, freshKeyring('other'));
    await expect(noKey.auditLog.recent(tenant.id, 10)).rejects.toBeInstanceOf(MasterKeyMissingError);
  });

  it('rotation re-wraps every tenant key; the old master key can then be retired', async () => {
    db = await createTestDatabase();
    const oldKey = generateKey();
    const newKey = generateKey();
    const before = createPostgresStore(db, keyringOf({ old: oldKey }, 'old'));
    const tenants = [await before.tenants.ensure('user-a'), await before.tenants.ensure('user-b')];
    for (const t of tenants) {
      await before.auditLog.record(t.id, { actor: 'user', action: 'note', outcome: 'ok', details: `${SECRET} ${t.syncUserId}` });
    }

    const both = keyringOf({ old: oldKey, new: newKey }, 'new');
    expect(await rewrapTenantKeys(db, both)).toBe(2);
    expect(await rewrapTenantKeys(db, both)).toBe(0);

    const after = createPostgresStore(db, keyringOf({ new: newKey }, 'new'));
    for (const t of tenants) {
      const [record] = await after.auditLog.recent(t.id, 1);
      expect(record?.details).toBe(`${SECRET} ${t.syncUserId}`);
    }
    // A tenant created after rotation is wrapped by the new key right away.
    const late = await after.tenants.ensure('user-c');
    await after.auditLog.record(late.id, { actor: 'user', action: 'note', outcome: 'ok', details: 'c' });
    expect((await after.auditLog.recent(late.id, 1))[0]?.details).toBe('c');
  });
});
