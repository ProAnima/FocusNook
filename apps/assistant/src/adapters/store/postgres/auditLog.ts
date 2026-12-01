// AuditLog on PostgreSQL. `details` may quote user content and is sealed with the
// tenant's data key; the other columns are machine names and identifiers.
import type { TenantId } from '../../../domain/tenant.ts';
import type { AuditActor, AuditEntry, AuditLog, AuditOutcome, AuditRecord } from '../../../ports/auditLog.ts';
import { asBytes, withTenant, type Database } from './database.ts';
import type { FieldCipher } from './fieldCipher.ts';

const DETAILS = 'audit_log.details';

type AuditRow = {
  id: string;
  occurred_at: Date;
  actor: AuditActor;
  action: string;
  outcome: AuditOutcome;
  target_kind: string | null;
  target_id: string | null;
  details: unknown;
};

export class PgAuditLog implements AuditLog {
  readonly #db: Database;
  readonly #cipher: FieldCipher;

  constructor(db: Database, cipher: FieldCipher) {
    this.#db = db;
    this.#cipher = cipher;
  }

  record(tenantId: TenantId, entry: AuditEntry): Promise<void> {
    return withTenant(this.#db, tenantId, async (client) => {
      const details =
        entry.details === undefined ? null : await this.#cipher.seal(client, tenantId, DETAILS, entry.details);
      await client.query(
        `INSERT INTO audit_log (tenant_id, actor, action, outcome, target_kind, target_id, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [tenantId, entry.actor, entry.action, entry.outcome, entry.targetKind ?? null, entry.targetId ?? null, details],
      );
    });
  }

  recent(tenantId: TenantId, limit: number): Promise<AuditRecord[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<AuditRow>(
        `SELECT id::text AS id, occurred_at, actor, action, outcome, target_kind, target_id, details
         FROM audit_log WHERE tenant_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT $2`,
        [tenantId, limit],
      );
      const records: AuditRecord[] = [];
      for (const row of rows) {
        const details =
          row.details === null ? undefined : await this.#cipher.open(client, tenantId, DETAILS, asBytes(row.details));
        records.push(toRecord(row, details));
      }
      return records;
    });
  }
}

function toRecord(row: AuditRow, details: string | undefined): AuditRecord {
  return {
    id: row.id,
    occurredAt: row.occurred_at,
    actor: row.actor,
    action: row.action,
    outcome: row.outcome,
    ...(row.target_kind === null ? {} : { targetKind: row.target_kind }),
    ...(row.target_id === null ? {} : { targetId: row.target_id }),
    ...(details === undefined ? {} : { details }),
  };
}
