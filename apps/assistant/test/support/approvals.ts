// Approvals for scenario tests: the in-memory store, an audit log that keeps entries in
// an array, a clock the test moves by hand.
import { sha256Hex } from '../../src/adapters/crypto/digest.ts';
import { MemoryApprovalStore } from '../../src/adapters/store/memory/approvals.ts';
import { approvalGate, type ApprovalDeps, type ApprovalGate } from '../../src/app/approvals.ts';
import { parseTenantId, type TenantId } from '../../src/domain/tenant.ts';
import type { AutonomyRule } from '../../src/domain/toolPolicy.ts';
import type { AuditEntry, AuditLog, AuditRecord } from '../../src/ports/auditLog.ts';

export const TENANT = parseTenantId('0193a7c2-5b1e-7c3d-9f00-00000000aaaa') as TenantId;

export class MemoryAuditLog implements AuditLog {
  readonly entries: AuditRecord[] = [];

  record(_tenantId: TenantId, entry: AuditEntry): Promise<void> {
    this.entries.push({ ...entry, id: String(this.entries.length + 1), occurredAt: new Date(0) });
    return Promise.resolve();
  }

  recent(_tenantId: TenantId, limit: number): Promise<AuditRecord[]> {
    return Promise.resolve(this.entries.slice(-limit).reverse());
  }
}

export type ApprovalFixture = {
  readonly store: MemoryApprovalStore;
  readonly audit: MemoryAuditLog;
  readonly deps: ApprovalDeps;
  readonly clock: { now: Date; advance(ms: number): void };
  gate(rules?: readonly AutonomyRule[]): ApprovalGate;
};

export function approvalFixture(start = new Date('2026-12-17T07:00:00Z')): ApprovalFixture {
  const store = new MemoryApprovalStore();
  const audit = new MemoryAuditLog();
  const clock = {
    now: start,
    advance(ms: number) { this.now = new Date(this.now.getTime() + ms); },
  };
  const deps: ApprovalDeps = { store, audit, sha256Hex, now: () => clock.now };
  return { store, audit, deps, clock, gate: (rules = []) => approvalGate(deps, TENANT, rules) };
}
