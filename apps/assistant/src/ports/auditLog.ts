import type { TenantId } from '../domain/tenant.ts';

export const AUDIT_ACTORS = ['user', 'assistant', 'system'] as const;
export type AuditActor = (typeof AUDIT_ACTORS)[number];

export const AUDIT_OUTCOMES = ['ok', 'denied', 'failed'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export type AuditEntry = {
  readonly actor: AuditActor;
  /** Machine name of the action, e.g. `planner.move_item`: never user content. */
  readonly action: string;
  readonly outcome: AuditOutcome;
  readonly targetKind?: string;
  readonly targetId?: string;
  /** Free text that may quote user content: stored encrypted with the tenant key. */
  readonly details?: string;
};

export type AuditRecord = AuditEntry & { readonly id: string; readonly occurredAt: Date };

export interface AuditLog {
  record(tenantId: TenantId, entry: AuditEntry): Promise<void>;
  /** Newest first. */
  recent(tenantId: TenantId, limit: number): Promise<AuditRecord[]>;
}
