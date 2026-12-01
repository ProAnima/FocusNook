// Tenant data keys: 256-bit random keys, stored only wrapped (AES-256-GCM) by the
// active master key. Unwrapped keys live in process memory only.
import type { TenantId } from '../../../domain/tenant.ts';
import { generateKey, open, seal } from '../../crypto/aead.ts';
import type { MasterKeyring } from '../../crypto/masterKeys.ts';
import { asBytes, withTenant, type Database, type SqlClient } from './database.ts';

export type DataKey = { readonly version: number; readonly key: Uint8Array };

type KeyRow = { version: number; master_key_id: string; wrapped_key: unknown };

function wrapAad(tenantId: TenantId, version: number, masterKeyId: string): string {
  return `focusnook-assistant/tenant-key/v1|${tenantId}|${version}|${masterKeyId}`;
}

export class TenantKeys {
  readonly #keyring: MasterKeyring;
  readonly #cache = new Map<string, DataKey>();

  constructor(keyring: MasterKeyring) {
    this.#keyring = keyring;
  }

  /** Creates version 1 of the tenant's data key. The client must be in the tenant's scope. */
  async create(client: SqlClient, tenantId: TenantId): Promise<void> {
    const dataKey = { version: 1, key: generateKey() };
    const masterId = this.#keyring.activeId;
    const wrapped = seal(this.#keyring.key(masterId), dataKey.key, wrapAad(tenantId, 1, masterId));
    await client.query(
      'INSERT INTO tenant_keys (tenant_id, version, master_key_id, wrapped_key) VALUES ($1, 1, $2, $3)',
      [tenantId, masterId, wrapped],
    );
    this.#cache.set(`${tenantId}:current`, dataKey);
    this.#cache.set(`${tenantId}:1`, dataKey);
  }

  /** The newest data key: new values are sealed with it. */
  async current(client: SqlClient, tenantId: TenantId): Promise<DataKey> {
    const cached = this.#cache.get(`${tenantId}:current`);
    if (cached) return cached;
    const rows = await client.query<KeyRow>(
      `SELECT version, master_key_id, wrapped_key FROM tenant_keys
       WHERE tenant_id = $1 ORDER BY version DESC LIMIT 1`,
      [tenantId],
    );
    const dataKey = this.#unwrapRow(tenantId, rows[0]);
    this.#cache.set(`${tenantId}:current`, dataKey);
    return dataKey;
  }

  /** A specific version, for values sealed before a data key rotation. */
  async version(client: SqlClient, tenantId: TenantId, version: number): Promise<DataKey> {
    const cached = this.#cache.get(`${tenantId}:${version}`);
    if (cached) return cached;
    const rows = await client.query<KeyRow>(
      'SELECT version, master_key_id, wrapped_key FROM tenant_keys WHERE tenant_id = $1 AND version = $2',
      [tenantId, version],
    );
    const dataKey = this.#unwrapRow(tenantId, rows[0]);
    this.#cache.set(`${tenantId}:${version}`, dataKey);
    return dataKey;
  }

  #unwrapRow(tenantId: TenantId, row: KeyRow | undefined): DataKey {
    if (!row) throw new TenantKeyMissingError();
    const aad = wrapAad(tenantId, row.version, row.master_key_id);
    const key = open(this.#keyring.key(row.master_key_id), asBytes(row.wrapped_key), aad);
    return { version: row.version, key };
  }
}

export class TenantKeyMissingError extends Error {
  constructor() {
    super('tenant has no data key');
    this.name = 'TenantKeyMissingError';
  }
}

/**
 * Master key rotation: re-wraps every tenant key that is not wrapped by the active
 * master key. Idempotent and resumable (one transaction per tenant). Data keys and
 * the content they seal do not change. Retire the old master key only after this
 * returns. See docs/assistant-architecture.md, "Ключи и ротация".
 */
export async function rewrapTenantKeys(db: Database, keyring: MasterKeyring): Promise<number> {
  const tenants = await db.transaction((client) =>
    client.query<{ id: TenantId }>('SELECT id::text AS id FROM tenants ORDER BY id'),
  );
  let rewrapped = 0;
  for (const { id } of tenants) {
    rewrapped += await withTenant(db, id, (client) => rewrapTenant(client, id, keyring));
  }
  return rewrapped;
}

async function rewrapTenant(client: SqlClient, tenantId: TenantId, keyring: MasterKeyring): Promise<number> {
  const stale = await client.query<KeyRow>(
    `SELECT version, master_key_id, wrapped_key FROM tenant_keys
     WHERE tenant_id = $1 AND master_key_id <> $2 FOR UPDATE`,
    [tenantId, keyring.activeId],
  );
  for (const row of stale) {
    const key = open(keyring.key(row.master_key_id), asBytes(row.wrapped_key), wrapAad(tenantId, row.version, row.master_key_id));
    const wrapped = seal(keyring.key(keyring.activeId), key, wrapAad(tenantId, row.version, keyring.activeId));
    await client.query(
      'UPDATE tenant_keys SET master_key_id = $3, wrapped_key = $4 WHERE tenant_id = $1 AND version = $2',
      [tenantId, row.version, keyring.activeId, wrapped],
    );
  }
  return stale.length;
}
