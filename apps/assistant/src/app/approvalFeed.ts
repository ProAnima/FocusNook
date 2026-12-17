// The approval feed of an account (AS-C5): list, decide and cancel cards from any
// device, tell every device about each change, and run approved calls once their
// cancel window has passed (also after a restart: `resume`).
import type { DeviceEvent } from '../contracts/assistantApi.ts';
import type { RunLimits } from '../domain/runLimits.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { AutonomyRule } from '../domain/toolPolicy.ts';
import type { ApprovalRecord } from '../ports/approvals.ts';
import type { ToolHost } from '../ports/tools.ts';
import {
  approvalView, cancelApproval, decideApproval, executeApproval, failInterruptedApproval, proposeApproval, refreshApproval,
  type ApprovalDeps, type ApprovalGate, type ApprovalResult,
} from './approvals.ts';
import type { DeviceEventBus } from './eventBus.ts';

export type ApprovalFeedDeps = ApprovalDeps & {
  readonly tools: (tenantId: TenantId) => ToolHost;
  readonly bus: DeviceEventBus;
  /** setTimeout in production; tests run timers by hand. */
  /** `run` settles when the run is over; production timers ignore that, tests await it. */
  readonly setTimer: (run: () => Promise<void>, ms: number) => void;
  /** Reports a failure of background work (the logger, without content). */
  readonly onError: (err: unknown, approvalId: string) => void;
  readonly limits?: RunLimits;
};

/** Approved calls are not stopped from outside: they end by the tool's time limit. */
const NEVER = new AbortController().signal;

export class ApprovalFeed {
  readonly #deps: ApprovalFeedDeps;
  /** Approvals with a timer set in this process: never two timers for one card. */
  readonly #scheduled = new Set<string>();

  constructor(deps: ApprovalFeedDeps) {
    this.#deps = deps;
  }

  /** What the agent loop gets: new cards also go to every device. */
  gate(tenantId: TenantId, rules: readonly AutonomyRule[]): ApprovalGate {
    return {
      rules,
      propose: async (request) => {
        const approval = await proposeApproval(this.#deps, tenantId, request);
        this.#publish(tenantId, { type: 'approval_requested', turnId: request.turnId, approval: approvalView(approval) });
        return approval;
      },
    };
  }

  /** Open cards, oldest first; approved ones whose timer was lost are picked up again. */
  async list(tenantId: TenantId, limit: number): Promise<ApprovalRecord[]> {
    const open: ApprovalRecord[] = [];
    for (const record of await this.#deps.store.listOpen(tenantId, limit)) {
      const fresh = await refreshApproval(this.#deps, tenantId, record);
      if (fresh.state === 'approved') this.#schedule(tenantId, fresh);
      if (fresh.state === 'proposed' || fresh.state === 'approved') open.push(fresh);
    }
    return open;
  }

  async decide(tenantId: TenantId, id: string, decision: Parameters<typeof decideApproval>[3]): Promise<ApprovalResult> {
    const result = await decideApproval(this.#deps, tenantId, id, decision);
    if (result.ok) {
      this.#updated(tenantId, result.approval);
      if (result.approval.state === 'approved') this.#schedule(tenantId, result.approval);
    } else if (result.refusal === 'expired') {
      const record = await this.#deps.store.get(tenantId, id);
      if (record) this.#updated(tenantId, record);
    }
    return result;
  }

  async cancel(tenantId: TenantId, id: string): Promise<ApprovalResult> {
    const result = await cancelApproval(this.#deps, tenantId, id);
    if (result.ok) this.#updated(tenantId, result.approval);
    return result;
  }

  /**
   * After a restart: approved cards get their timers back; cards cut off mid-call end as
   * failed (`interrupted`), because nobody knows whether the call went out.
   */
  async resume(cards: readonly { tenantId: TenantId; id: string }[]): Promise<void> {
    for (const { tenantId, id } of cards) {
      const record = await this.#deps.store.get(tenantId, id);
      if (record?.state === 'approved') this.#schedule(tenantId, record);
      if (record?.state === 'executing') {
        const result = await failInterruptedApproval(this.#deps, tenantId, record);
        if (result.ok) this.#updated(tenantId, result.approval);
      }
    }
  }

  #schedule(tenantId: TenantId, approval: ApprovalRecord): void {
    if (this.#scheduled.has(approval.id)) return;
    this.#scheduled.add(approval.id);
    const waitMs = Math.max(0, (approval.executeAfter?.getTime() ?? 0) - this.#deps.now().getTime());
    this.#deps.setTimer(
      () =>
        this.#run(tenantId, approval.id).then(
          (again) => {
            this.#scheduled.delete(approval.id);
            if (again) this.#schedule(tenantId, again);
          },
          (err: unknown) => {
            this.#scheduled.delete(approval.id);
            this.#deps.onError(err, approval.id);
          },
        ),
      waitMs,
    );
  }

  /**
   * A card cancelled meanwhile is refused by the state machine and stays as it is. A timer
   * that fired early (timers and the wall clock drift apart) returns the card to wait
   * again. The call is bounded by the tool's own time limit.
   */
  async #run(tenantId: TenantId, id: string): Promise<ApprovalRecord | null> {
    const deps = { ...this.#deps, tools: this.#deps.tools(tenantId) };
    const result = await executeApproval(deps, tenantId, id, NEVER);
    if (result.ok) {
      this.#updated(tenantId, result.approval);
      return null;
    }
    const record = await this.#deps.store.get(tenantId, id);
    if (record?.state === 'failed') this.#updated(tenantId, record);
    return result.refusal === 'too_early' && record?.state === 'approved' ? record : null;
  }

  #updated(tenantId: TenantId, approval: ApprovalRecord): void {
    this.#publish(tenantId, { type: 'approval_updated', approval: approvalView(approval) });
  }

  #publish(tenantId: TenantId, event: DeviceEvent): void {
    this.#deps.bus.publish(tenantId, event);
  }
}
