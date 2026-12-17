// ApprovalStore on PostgreSQL (migrations/0003_approvals.sql). payload and preview are
// sealed with the tenant's data key; the state moves by compare-and-set, so of two
// executors racing on one approval exactly one gets `executing`.
import type { ApprovalState } from '../../../domain/approval.ts';
import type { RunChannel } from '../../../domain/runLimits.ts';
import type { TenantId } from '../../../domain/tenant.ts';
import type { RiskClass, RunOrigin } from '../../../domain/toolPolicy.ts';
import type { ApprovalPatch, ApprovalRecord, ApprovalStore, NewApproval } from '../../../ports/approvals.ts';
import { asBytes, withTenant, type Database, type SqlClient } from './database.ts';
import type { FieldCipher } from './fieldCipher.ts';

const PAYLOAD = 'approvals.payload';
const PREVIEW = 'approvals.preview';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COLUMNS = `id::text AS id, conversation_id, turn_id, tool, risk_class, origin, channel, payload, preview,
  payload_hash, state, created_at, expires_at, execute_after, decided_at, finished_at, outcome`;

type ApprovalRow = {
  id: string;
  conversation_id: string;
  turn_id: string;
  tool: string;
  risk_class: RiskClass;
  origin: RunOrigin;
  channel: RunChannel;
  payload: unknown;
  preview: unknown;
  payload_hash: string;
  state: ApprovalState;
  created_at: Date;
  expires_at: Date;
  execute_after: Date | null;
  decided_at: Date | null;
  finished_at: Date | null;
  outcome: string | null;
};

export class PgApprovalStore implements ApprovalStore {
  readonly #db: Database;
  readonly #cipher: FieldCipher;

  constructor(db: Database, cipher: FieldCipher) {
    this.#db = db;
    this.#cipher = cipher;
  }

  create(tenantId: TenantId, a: NewApproval): Promise<ApprovalRecord> {
    return withTenant(this.#db, tenantId, async (client) => {
      const payload = await this.#cipher.seal(client, tenantId, PAYLOAD, a.payload);
      const preview = await this.#cipher.seal(client, tenantId, PREVIEW, a.preview);
      const [row] = await client.query<{ id: string }>(
        `INSERT INTO approvals (tenant_id, conversation_id, turn_id, tool, risk_class, origin, channel,
           payload, preview, payload_hash, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id::text AS id`,
        [tenantId, a.conversationId, a.turnId, a.tool, a.riskClass, a.origin, a.channel,
          payload, preview, a.payloadHash, a.createdAt, a.expiresAt],
      );
      if (!row) throw new Error('approval insert returned no row');
      return { ...a, id: row.id, state: 'proposed', executeAfter: null, decidedAt: null, finishedAt: null, outcome: null };
    });
  }

  get(tenantId: TenantId, id: string): Promise<ApprovalRecord | null> {
    if (!UUID.test(id)) return Promise.resolve(null);
    return withTenant(this.#db, tenantId, async (client) => {
      const [row] = await client.query<ApprovalRow>(
        `SELECT ${COLUMNS} FROM approvals WHERE tenant_id = $1 AND id = $2`, [tenantId, id],
      );
      return row ? this.#open(client, tenantId, row) : null;
    });
  }

  update(tenantId: TenantId, id: string, from: ApprovalState, patch: ApprovalPatch): Promise<boolean> {
    if (!UUID.test(id)) return Promise.resolve(false);
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query(
        `UPDATE approvals SET state = $4,
           execute_after = coalesce($5, execute_after), decided_at = coalesce($6, decided_at),
           finished_at = coalesce($7, finished_at), outcome = coalesce($8, outcome)
         WHERE tenant_id = $1 AND id = $2 AND state = $3 RETURNING id`,
        [tenantId, id, from, patch.state, patch.executeAfter ?? null, patch.decidedAt ?? null,
          patch.finishedAt ?? null, patch.outcome ?? null],
      );
      return rows.length === 1;
    });
  }

  listOpen(tenantId: TenantId, limit: number): Promise<ApprovalRecord[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<ApprovalRow>(
        `SELECT ${COLUMNS} FROM approvals WHERE tenant_id = $1 AND state IN ('proposed', 'approved')
         ORDER BY created_at, id LIMIT $2`,
        [tenantId, limit],
      );
      const records: ApprovalRecord[] = [];
      for (const row of rows) records.push(await this.#open(client, tenantId, row));
      return records;
    });
  }

  async #open(client: SqlClient, tenantId: TenantId, row: ApprovalRow): Promise<ApprovalRecord> {
    return {
      id: row.id, conversationId: row.conversation_id, turnId: row.turn_id, tool: row.tool,
      riskClass: row.risk_class, origin: row.origin, channel: row.channel,
      payload: await this.#cipher.open(client, tenantId, PAYLOAD, asBytes(row.payload)),
      preview: await this.#cipher.open(client, tenantId, PREVIEW, asBytes(row.preview)),
      payloadHash: row.payload_hash, state: row.state, createdAt: row.created_at, expiresAt: row.expires_at,
      executeAfter: row.execute_after, decidedAt: row.decided_at, finishedAt: row.finished_at, outcome: row.outcome,
    };
  }
}
