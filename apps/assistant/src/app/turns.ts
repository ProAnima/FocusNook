// A person's turn through the API (AS-C5): checks before anything runs (idempotency,
// one running turn per conversation, today's budget), then the agent loop with the
// stored history, then the new messages saved. Running turns can be cancelled by id.
import type { TurnEvent, UserTurnRequest } from '../contracts/assistantApi.ts';
import { localClock, titleFrom, type LocalClock } from '../domain/localTime.ts';
import type { RunLimits } from '../domain/runLimits.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { AutonomyRule } from '../domain/toolPolicy.ts';
import type { ConversationStore, NewMessage } from '../ports/conversations.ts';
import type { LlmMessage } from '../ports/llm.ts';
import type { ToolHost } from '../ports/tools.ts';
import type { UsageLedger } from '../ports/usageLedger.ts';
import { runAgentTurn, type AgentTurnOutcome } from './agentLoop.ts';
import type { ApprovalFeed } from './approvalFeed.ts';
import type { ResolvedModel } from './credentials.ts';

/** Ids on the wire have one spelling (the contract's `Id`); the API refuses any other. */
export { isCanonicalId } from '../domain/ids.ts';

export type TurnServiceDeps = {
  readonly conversations: ConversationStore;
  readonly resolveModel: (tenantId: TenantId) => Promise<ResolvedModel | null>;
  readonly tools: (tenantId: TenantId) => ToolHost;
  readonly rules: (tenantId: TenantId) => Promise<readonly AutonomyRule[]>;
  readonly approvals: ApprovalFeed;
  readonly usage: UsageLedger;
  /** Model tokens (all counters) one account may spend per UTC day. */
  readonly dailyTokenQuota: number;
  readonly now: () => Date;
  readonly marker: () => string;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly limits?: RunLimits;
  /** Model messages replayed from the conversation (the newest ones). */
  readonly historyMessages?: number;
};

/** What the API reads of stored conversations (re-exported for the api layer). */
export type ConversationReader = Pick<ConversationStore, 'list' | 'messages'>;

export type TurnRefusal = 'invalid_local_time' | 'conflict' | 'not_found' | 'quota_exceeded';

/** A started turn: `run` streams its events and resolves when it is saved. */
export type StartedTurn = {
  readonly turnId: string;
  readonly conversationId: string;
  run(emit: (event: TurnEvent) => void): Promise<void>;
};

type Running = { readonly tenantId: TenantId; readonly controller: AbortController };

export class TurnService {
  readonly #deps: TurnServiceDeps;
  readonly #running = new Map<string, Running>();
  /** `tenant:conversation` keys with a turn starting or running: one at a time. */
  readonly #busy = new Set<string>();

  constructor(deps: TurnServiceDeps) {
    this.#deps = deps;
  }

  async start(tenantId: TenantId, request: UserTurnRequest): Promise<StartedTurn | TurnRefusal> {
    const clock = localClock(request.localTime, request.utcOffset);
    if (!clock) return 'invalid_local_time';
    // Reserved before the first await, so two requests at once cannot both pass.
    const key = request.conversationId === undefined ? null : `${tenantId}:${request.conversationId}`;
    if (key !== null && this.#busy.has(key)) return 'conflict';
    if (key !== null) this.#busy.add(key);
    let started: StartedTurn | TurnRefusal = 'conflict';
    try {
      started = await this.#begin(tenantId, request, clock);
    } finally {
      if (key !== null && typeof started === 'string') this.#busy.delete(key);
    }
    if (typeof started === 'string') return started;
    const turn = started;
    const busyKey = `${tenantId}:${turn.conversationId}`;
    this.#busy.add(busyKey);
    return { ...turn, run: (emit) => turn.run(emit).finally(() => this.#busy.delete(busyKey)) };
  }

  async #begin(tenantId: TenantId, request: UserTurnRequest, clock: LocalClock): Promise<StartedTurn | TurnRefusal> {
    if (await this.#overQuota(tenantId)) return 'quota_exceeded';
    const started = await this.#deps.conversations.startTurn(tenantId, {
      clientTurnId: request.clientTurnId, conversationId: request.conversationId ?? null,
      title: titleFrom(request.text), at: this.#deps.now(),
    });
    if (started.kind === 'duplicate') return 'conflict';
    if (started.kind === 'no_conversation') return 'not_found';
    const { turnId, conversationId } = started;
    const controller = new AbortController();
    this.#running.set(turnId, { tenantId, controller });
    return {
      turnId, conversationId,
      run: (emit) => this.#run(tenantId, { turnId, conversationId, request, clock, signal: controller.signal }, emit)
        .finally(() => this.#running.delete(turnId)),
    };
  }

  /** The person's "stop": false when no such turn runs for this account. */
  cancel(tenantId: TenantId, turnId: string): boolean {
    const running = this.#running.get(turnId);
    if (running?.tenantId !== tenantId) return false;
    running.controller.abort();
    return true;
  }

  async #overQuota(tenantId: TenantId): Promise<boolean> {
    const now = this.#deps.now();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const totals = await this.#deps.usage.totalsSince(tenantId, dayStart);
    const used = totals.reduce((sum, t) => sum + t.inputTokens + t.outputTokens + t.cacheReadTokens + t.cacheWriteTokens, 0);
    return used >= this.#deps.dailyTokenQuota;
  }

  async #run(tenantId: TenantId, t: TurnRun, emit: (event: TurnEvent) => void): Promise<void> {
    let begun = false;
    const send = (event: TurnEvent): void => {
      begun ||= event.type === 'turn_started';
      emit(event);
    };
    let done: { outcome: AgentTurnOutcome; previous: number } | null;
    try {
      done = await this.#agent(tenantId, t, send);
    } catch (err) {
      // The client always gets a start and an end, even when the store or the keys fail.
      if (!begun) send({ type: 'turn_started', turnId: t.turnId, conversationId: t.conversationId });
      send({ type: 'turn_failed', turnId: t.turnId, error: 'internal' });
      await this.#save(tenantId, t, [], { status: 'failed', stopReason: null, failure: 'internal' });
      throw err;
    }
    if (done === null) return this.#save(tenantId, t, [], { status: 'failed', stopReason: null, failure: 'no_model' });
    const { outcome, previous } = done;
    // A failed turn keeps no messages: the next turn must not start after a dangling question.
    const fresh = outcome.status === 'completed' ? visible(outcome.messages.slice(previous), t.request.text) : [];
    return this.#save(tenantId, t, fresh, { status: outcome.status, stopReason: outcome.stopReason, failure: outcome.failure });
  }

  /** The agent loop over the saved history; null (after telling the client) when no model is set. */
  async #agent(tenantId: TenantId, t: TurnRun, emit: (event: TurnEvent) => void): Promise<{ outcome: AgentTurnOutcome; previous: number } | null> {
    const model = await this.#deps.resolveModel(tenantId);
    if (!model) {
      emit({ type: 'turn_started', turnId: t.turnId, conversationId: t.conversationId });
      emit({ type: 'turn_failed', turnId: t.turnId, error: 'no_model' });
      return null;
    }
    const history = await this.#deps.conversations.history(tenantId, t.conversationId, this.#deps.historyMessages ?? 60);
    const outcome = await runAgentTurn({
      turnId: t.turnId, conversationId: t.conversationId, history, text: t.request.text,
      origin: 'user', channel: 'text', now: t.clock, signal: t.signal,
    }, {
      llm: model.provider, model: model.model, tools: this.#deps.tools(tenantId),
      approvals: this.#deps.approvals.gate(tenantId, await this.#deps.rules(tenantId)),
      emit, marker: this.#deps.marker, sleep: this.#deps.sleep, ...(this.#deps.limits ? { limits: this.#deps.limits } : {}),
      recordUsage: (u) => this.#deps.usage.record(tenantId, { kind: 'llm', provider: model.provider.id, model: model.model, ...u, audioMs: 0 }, this.#deps.now()),
    });
    return { outcome, previous: history.length };
  }

  #save(tenantId: TenantId, t: TurnRun, messages: readonly NewMessage[], end: Parameters<ConversationStore['finishTurn']>[1]['end']): Promise<void> {
    return this.#deps.conversations.finishTurn(tenantId, { turnId: t.turnId, conversationId: t.conversationId, messages, end, at: this.#deps.now() });
  }
}

type TurnRun = {
  readonly turnId: string;
  readonly conversationId: string;
  readonly request: UserTurnRequest;
  readonly clock: LocalClock;
  readonly signal: AbortSignal;
};

/** The person sees their own words (not the service block) and the assistant's text. */
function visible(messages: readonly LlmMessage[], personText: string): NewMessage[] {
  return messages.map((message, index) => {
    if (index === 0 && message.role === 'user') return { message, text: personText };
    if (message.role === 'user') return { message, text: null };
    const text = message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('').trim();
    return { message, text: text === '' ? null : text };
  });
}
