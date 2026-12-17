// Approvals (ADR 0007, AS-C4): a call the policy does not let run becomes a card; only
// the person decides it, through the API from their device (there is no tool for the
// model to approve anything); exactly the approved payload runs, once, after the cancel
// window. Every step goes to the audit log without content.
import {
  DEFAULT_APPROVAL_TIMINGS, expiresAt, isStale, step,
  type ApprovalRefusal, type ApprovalStep, type ApprovalTimings,
} from '../domain/approval.ts';
import { approvalPreview } from '../domain/approvalPreview.ts';
import { canonicalJson } from '../domain/canonicalJson.ts';
import { DEFAULT_RUN_LIMITS, toolTimeoutMs, type RunChannel, type RunLimits } from '../domain/runLimits.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { AutonomyRule, RiskClass, RunOrigin } from '../domain/toolPolicy.ts';
import type { Approval, ApprovalDecision } from '../contracts/assistantApi.ts';
import type { ApprovalPatch, ApprovalRecord, ApprovalStore } from '../ports/approvals.ts';
import type { AuditActor, AuditLog } from '../ports/auditLog.ts';
import type { ToolHost, ToolResult } from '../ports/tools.ts';

export type ApprovalDeps = {
  readonly store: ApprovalStore;
  readonly audit: AuditLog;
  readonly sha256Hex: (text: string) => string;
  readonly now: () => Date;
  readonly timings?: ApprovalTimings;
  /**
   * The audit write after a state change failed. The change stands (rolling it back is
   * not possible here), so the card keeps moving instead of getting stuck; the failure
   * goes to the operator. Without it the error is thrown, as tests want.
   */
  readonly onAuditError?: (err: unknown, approvalId: string) => void;
};

export type ExecutionDeps = ApprovalDeps & { readonly tools: ToolHost; readonly limits?: RunLimits };

export type ProposalRequest = {
  readonly conversationId: string;
  readonly turnId: string;
  readonly tool: string;
  readonly input: unknown;
  readonly riskClass: RiskClass;
  readonly origin: RunOrigin;
  readonly channel: RunChannel;
};

export type ApprovalResult =
  | { readonly ok: true; readonly approval: ApprovalRecord }
  | { readonly ok: false; readonly refusal: ApprovalRefusal };

export type ExecutionResult =
  | { readonly ok: true; readonly approval: ApprovalRecord; readonly result: ToolResult }
  | { readonly ok: false; readonly refusal: ApprovalRefusal };

/** What the agent loop needs: the person's autonomy rules and a way to open a card. */
export type ApprovalGate = {
  readonly rules: readonly AutonomyRule[];
  propose(request: ProposalRequest): Promise<ApprovalRecord>;
};

export function approvalGate(deps: ApprovalDeps, tenantId: TenantId, rules: readonly AutonomyRule[]): ApprovalGate {
  return { rules, propose: (request) => proposeApproval(deps, tenantId, request) };
}

export async function proposeApproval(deps: ApprovalDeps, tenantId: TenantId, req: ProposalRequest): Promise<ApprovalRecord> {
  const payload = canonicalJson(req.input);
  const createdAt = deps.now();
  const record = await deps.store.create(tenantId, {
    conversationId: req.conversationId, turnId: req.turnId, tool: req.tool, riskClass: req.riskClass,
    origin: req.origin, channel: req.channel, payload, payloadHash: deps.sha256Hex(payload),
    preview: approvalPreview(req.tool, req.input), createdAt,
    expiresAt: expiresAt(createdAt, req.channel, timingsOf(deps)),
  });
  await audit(deps, tenantId, record, 'assistant', 'approval.propose', null);
  return record;
}

/** The person's yes or no. Both must name the hash of the card they saw. */
export async function decideApproval(
  deps: ApprovalDeps, tenantId: TenantId, id: string, decision: ApprovalDecision,
): Promise<ApprovalResult> {
  const record = await current(deps, tenantId, id);
  if (!record.ok) return record;
  const s: ApprovalStep = decision.decision === 'approve'
    ? { type: 'approve', payloadHash: decision.payloadHash }
    : { type: 'reject', payloadHash: decision.payloadHash };
  return apply(deps, tenantId, record.approval, s, 'user', { decidedAt: deps.now() });
}

/** "Stop, don't send": works only inside the cancel window. */
export async function cancelApproval(deps: ApprovalDeps, tenantId: TenantId, id: string): Promise<ApprovalResult> {
  const record = await current(deps, tenantId, id);
  if (!record.ok) return record;
  return apply(deps, tenantId, record.approval, { type: 'cancel' }, 'user', { finishedAt: deps.now() });
}

/**
 * Runs an approved call once. The state moves to `executing` by compare-and-set before
 * the call, so a second executor (a retry, another worker) is refused instead of
 * sending again. The stored payload is hashed again: a changed payload never runs.
 */
export async function executeApproval(
  deps: ExecutionDeps, tenantId: TenantId, id: string, signal: AbortSignal,
): Promise<ExecutionResult> {
  const found = await deps.store.get(tenantId, id);
  if (!found) return { ok: false, refusal: 'not_found' };
  const started = await apply(deps, tenantId, found, { type: 'start', payloadHash: deps.sha256Hex(found.payload) }, 'system', {});
  if (!started.ok) {
    if (started.refusal === 'hash_mismatch') await apply(deps, tenantId, found, { type: 'void' }, 'system', finished(deps, 'hash_mismatch'));
    return started;
  }
  const result = await callApproved(deps, started.approval, signal);
  const outcome = result.ok ? 'ok' : result.code;
  const done = await apply(deps, tenantId, started.approval, { type: 'finish', ok: result.ok }, 'system', finished(deps, outcome));
  return done.ok ? { ok: true, approval: done.approval, result } : done;
}

async function callApproved(deps: ExecutionDeps, approval: ApprovalRecord, signal: AbortSignal): Promise<ToolResult> {
  const input = parsePayload(approval.payload);
  if (input === undefined || !deps.tools.validate(approval.tool, input)) return { ok: false, code: 'invalid_input' };
  const timeout = AbortSignal.timeout(toolTimeoutMs(deps.limits ?? DEFAULT_RUN_LIMITS, approval.riskClass));
  try {
    return await deps.tools.call(approval.tool, input, AbortSignal.any([signal, timeout]), { idempotencyKey: approval.id });
  } catch {
    if (timeout.aborted) return { ok: false, code: 'timeout' };
    return { ok: false, code: signal.aborted ? 'cancelled' : 'failed' };
  }
}

function parsePayload(payload: string): unknown {
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return undefined;
  }
}

/** Loads a card; a proposed card past its life expires here, on first touch. */
async function current(deps: ApprovalDeps, tenantId: TenantId, id: string): Promise<ApprovalResult> {
  const record = await deps.store.get(tenantId, id);
  if (!record) return { ok: false, refusal: 'not_found' };
  if (!isStale(record, deps.now())) return { ok: true, approval: record };
  const expired = await apply(deps, tenantId, record, { type: 'expire' }, 'system', { finishedAt: deps.now() });
  return expired.ok ? { ok: false, refusal: 'expired' } : expired;
}

/** For lists: a card past its life is shown, and stored, as expired. */
/**
 * A card a stopped process left `executing`: whether the call went out is unknown, so it
 * ends as failed with outcome `interrupted` and is never run again on its own.
 */
export async function failInterruptedApproval(deps: ApprovalDeps, tenantId: TenantId, record: ApprovalRecord): Promise<ApprovalResult> {
  return apply(deps, tenantId, record, { type: 'finish', ok: false }, 'system', finished(deps, 'interrupted'));
}

export async function refreshApproval(deps: ApprovalDeps, tenantId: TenantId, record: ApprovalRecord): Promise<ApprovalRecord> {
  if (!isStale(record, deps.now())) return record;
  const expired = await apply(deps, tenantId, record, { type: 'expire' }, 'system', { finishedAt: deps.now() });
  return expired.ok ? expired.approval : ((await deps.store.get(tenantId, record.id)) ?? record);
}

type Extra = Omit<ApprovalPatch, 'state' | 'executeAfter'>;

async function apply(
  deps: ApprovalDeps, tenantId: TenantId, record: ApprovalRecord, s: ApprovalStep, actor: AuditActor, extra: Extra,
): Promise<ApprovalResult> {
  const result = step(record, s, deps.now(), timingsOf(deps));
  if (!result.ok) {
    await audit(deps, tenantId, record, actor, `approval.${s.type}`, result.refusal);
    return result;
  }
  const patch: ApprovalPatch = { ...extra, ...result.change };
  if (!(await deps.store.update(tenantId, record.id, record.state, patch))) {
    await audit(deps, tenantId, record, actor, `approval.${s.type}`, 'wrong_state');
    return { ok: false, refusal: 'wrong_state' };
  }
  const approval: ApprovalRecord = { ...record, ...patch };
  try {
    await audit(deps, tenantId, approval, actor, `approval.${s.type}`, null);
  } catch (err) {
    if (!deps.onAuditError) throw err;
    deps.onAuditError(err, record.id);
  }
  return { ok: true, approval };
}

function finished(deps: ApprovalDeps, outcome: string): Extra {
  return { finishedAt: deps.now(), outcome };
}

/** Machine values only: the payload and the card text stay in the encrypted record. */
async function audit(
  deps: ApprovalDeps, tenantId: TenantId, a: ApprovalRecord, actor: AuditActor, action: string, refusal: ApprovalRefusal | null,
): Promise<void> {
  const failed = a.state === 'failed' && refusal === null;
  await deps.audit.record(tenantId, {
    actor, action, outcome: refusal ? 'denied' : failed ? 'failed' : 'ok', targetKind: 'approval', targetId: a.id,
    details: JSON.stringify({
      tool: a.tool, riskClass: a.riskClass, origin: a.origin, payloadHash: a.payloadHash, state: a.state,
      ...(refusal ? { refusal } : {}), ...(a.outcome ? { outcome: a.outcome } : {}),
    }),
  });
}

function timingsOf(deps: ApprovalDeps): ApprovalTimings {
  return deps.timings ?? DEFAULT_APPROVAL_TIMINGS;
}

/** The card as the client sees it (contract `Approval`). */
export function approvalView(a: ApprovalRecord): Approval {
  return {
    id: a.id, tool: a.tool.slice(0, 64), riskClass: a.riskClass, origin: a.origin, preview: a.preview,
    payloadHash: a.payloadHash, state: a.state, createdAt: a.createdAt.toISOString(), expiresAt: a.expiresAt.toISOString(),
  };
}
