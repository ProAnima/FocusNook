// Start-up chores that look across tenants, run by the service's own role (like
// rewrapTenantKeys): they return ids only, and the per-tenant work goes through the
// tenant-scoped repositories afterwards.
import type { TenantId } from '../../../domain/tenant.ts';
import type { Database } from './database.ts';

/** Turns left `running` by a stopped process will never finish: mark them failed. */
export async function failInterruptedTurns(db: Database, at: Date): Promise<number> {
  const rows = await db.transaction((client) =>
    client.query(
      `UPDATE turns SET status = 'failed', failure = 'internal', finished_at = $1 WHERE status = 'running' RETURNING id`,
      [at],
    ),
  );
  return rows.length;
}

/**
 * Cards the stopped process left unfinished: approved ones wait for their call, and
 * executing ones were cut off mid-call. The feed picks both up after a restart.
 */
export async function unfinishedApprovals(db: Database): Promise<{ tenantId: TenantId; id: string }[]> {
  const rows = await db.transaction((client) =>
    client.query<{ tenant_id: string; id: string }>(
      "SELECT tenant_id::text AS tenant_id, id::text AS id FROM approvals WHERE state IN ('approved', 'executing') ORDER BY created_at",
    ),
  );
  return rows.map((r) => ({ tenantId: r.tenant_id as TenantId, id: r.id }));
}
