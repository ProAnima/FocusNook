// The narrow SQL surface the repositories use. Production runs it on node-postgres
// (pgDatabase.ts); tests run the same repositories on PGlite or a real server
// (test/support/database.ts).
import type { TenantId } from '../../../domain/tenant.ts';

export type Row = Record<string, unknown>;

export interface SqlClient {
  query<R extends Row = Row>(sql: string, params?: readonly unknown[]): Promise<R[]>;
  /** Runs one or more statements without parameters (migrations, SET). */
  exec(sql: string): Promise<void>;
}

export interface Database {
  transaction<T>(work: (client: SqlClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** NOLOGIN role that row-level security applies to (migrations/0001_tenants.sql). */
export const TENANT_ROLE = 'assistant_tenant';

/** Switches the rest of the current transaction into the tenant's scope. */
export async function enterTenantScope(client: SqlClient, tenantId: TenantId): Promise<void> {
  await client.exec(`SET LOCAL ROLE ${TENANT_ROLE}`);
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
}

/** A transaction in which only the given tenant's rows are visible or writable. */
export function withTenant<T>(
  db: Database,
  tenantId: TenantId,
  work: (client: SqlClient) => Promise<T>,
): Promise<T> {
  return db.transaction(async (client) => {
    await enterTenantScope(client, tenantId);
    return work(client);
  });
}

/** bytea comes back as Buffer from node-postgres and Uint8Array from PGlite. */
export function asBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  throw new TypeError('expected a bytea column');
}
