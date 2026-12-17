// Port to stored approvals (ADR 0007, table `approvals`). The payload and the card text
// may quote user content: the store keeps them encrypted with the tenant key; the hash,
// tool, class and states are machine values.
import type { ApprovalState } from '../domain/approval.ts';
import type { RunChannel } from '../domain/runLimits.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { RiskClass, RunOrigin } from '../domain/toolPolicy.ts';

/** Outcome of an executed approval: `ok` or a tool error code. */
export type ApprovalOutcome = string;

export type NewApproval = {
  readonly conversationId: string;
  readonly turnId: string;
  readonly tool: string;
  readonly riskClass: RiskClass;
  readonly origin: RunOrigin;
  readonly channel: RunChannel;
  /** Canonical JSON of the tool input: exactly what will run. */
  readonly payload: string;
  readonly payloadHash: string;
  readonly preview: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
};

export type ApprovalRecord = NewApproval & {
  readonly id: string;
  readonly state: ApprovalState;
  readonly executeAfter: Date | null;
  readonly decidedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly outcome: ApprovalOutcome | null;
};

export type ApprovalPatch = {
  readonly state: ApprovalState;
  readonly executeAfter?: Date;
  readonly decidedAt?: Date;
  readonly finishedAt?: Date;
  readonly outcome?: ApprovalOutcome;
};

export interface ApprovalStore {
  create(tenantId: TenantId, approval: NewApproval): Promise<ApprovalRecord>;
  /** Null for an unknown id, a malformed id or another tenant's approval. */
  get(tenantId: TenantId, id: string): Promise<ApprovalRecord | null>;
  /**
   * Compare-and-set: applies the patch only while the stored state is still `from`.
   * False means someone else moved it first; this is what makes execution happen once.
   */
  update(tenantId: TenantId, id: string, from: ApprovalState, patch: ApprovalPatch): Promise<boolean>;
  /** Cards still waiting for the person or for their cancel window, oldest first. */
  listOpen(tenantId: TenantId, limit: number): Promise<ApprovalRecord[]>;
}
