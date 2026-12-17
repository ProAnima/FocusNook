// Approvals in memory: for scenario tests, the live smoke run and local development.
// Same port and the same compare-and-set semantics as PgApprovalStore; the shared
// contract test (approvals.contract.ts) runs on both.
import { randomUUID } from 'node:crypto';
import type { ApprovalState } from '../../../domain/approval.ts';
import type { TenantId } from '../../../domain/tenant.ts';
import type { ApprovalPatch, ApprovalRecord, ApprovalStore, NewApproval } from '../../../ports/approvals.ts';

export class MemoryApprovalStore implements ApprovalStore {
  readonly #rows = new Map<string, { tenantId: TenantId; record: ApprovalRecord }>();

  create(tenantId: TenantId, approval: NewApproval): Promise<ApprovalRecord> {
    const record: ApprovalRecord = {
      ...approval, id: randomUUID(), state: 'proposed', executeAfter: null, decidedAt: null, finishedAt: null, outcome: null,
    };
    this.#rows.set(record.id, { tenantId, record });
    return Promise.resolve(record);
  }

  get(tenantId: TenantId, id: string): Promise<ApprovalRecord | null> {
    const row = this.#rows.get(id);
    return Promise.resolve(row?.tenantId === tenantId ? row.record : null);
  }

  /** Synchronous between check and write: no other call can interleave. */
  update(tenantId: TenantId, id: string, from: ApprovalState, patch: ApprovalPatch): Promise<boolean> {
    const row = this.#rows.get(id);
    if (row?.tenantId !== tenantId || row.record.state !== from) return Promise.resolve(false);
    row.record = { ...row.record, ...patch };
    return Promise.resolve(true);
  }

  listOpen(tenantId: TenantId, limit: number): Promise<ApprovalRecord[]> {
    const open = [...this.#rows.values()]
      .filter((r) => r.tenantId === tenantId && (r.record.state === 'proposed' || r.record.state === 'approved'))
      .map((r) => r.record)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return Promise.resolve(open.slice(0, limit));
  }

  /** Test hook: what an attacker with write access to the row could do. */
  tamper(id: string, payload: string): void {
    const row = this.#rows.get(id);
    if (row) row.record = { ...row.record, payload };
  }
}
