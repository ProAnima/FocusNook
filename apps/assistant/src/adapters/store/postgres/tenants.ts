// TenantDirectory on PostgreSQL. A tenant is created together with its data key,
// in one transaction, so a tenant without a key never exists.
import type { TenantId } from '../../../domain/tenant.ts';
import type { Tenant, TenantDirectory } from '../../../ports/tenants.ts';
import { enterTenantScope, type Database } from './database.ts';
import type { TenantKeys } from './tenantKeys.ts';

type TenantRow = { id: TenantId; sync_user_id: string; created_at: Date };

const COLUMNS = 'id::text AS id, sync_user_id, created_at';

function toTenant(row: TenantRow): Tenant {
  return { id: row.id, syncUserId: row.sync_user_id, createdAt: row.created_at };
}

export class PgTenantDirectory implements TenantDirectory {
  readonly #db: Database;
  readonly #keys: TenantKeys;

  constructor(db: Database, keys: TenantKeys) {
    this.#db = db;
    this.#keys = keys;
  }

  ensure(syncUserId: string): Promise<Tenant> {
    return this.#db.transaction(async (client) => {
      const created = await client.query<TenantRow>(
        `INSERT INTO tenants (sync_user_id) VALUES ($1)
         ON CONFLICT (sync_user_id) DO NOTHING RETURNING ${COLUMNS}`,
        [syncUserId],
      );
      const row = created[0];
      if (!row) {
        const existing = await client.query<TenantRow>(`SELECT ${COLUMNS} FROM tenants WHERE sync_user_id = $1`, [syncUserId]);
        if (!existing[0]) throw new Error('tenant vanished during ensure');
        return toTenant(existing[0]);
      }
      // The rest of the transaction runs in the new tenant's scope (row-level security).
      await enterTenantScope(client, row.id);
      await this.#keys.create(client, row.id);
      return toTenant(row);
    });
  }

  async findBySyncUserId(syncUserId: string): Promise<Tenant | null> {
    const rows = await this.#db.transaction((client) =>
      client.query<TenantRow>(`SELECT ${COLUMNS} FROM tenants WHERE sync_user_id = $1`, [syncUserId]),
    );
    return rows[0] ? toTenant(rows[0]) : null;
  }
}
