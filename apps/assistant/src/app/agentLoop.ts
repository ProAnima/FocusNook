// One user turn of the assistant (AS-C3): model → tools → model … until the model ends
// the turn, a limit is reached, the person cancels or the model fails. Streams TurnEvents
// for the client; returns the new history and counters. Calls the policy does not let
// run become approval cards (AS-C4, app/approvals.ts). Memory (AS-S1) plugs in later.
import { DEFAULT_RUN_LIMITS, retryDelayMs, type RunChannel, type RunLimits } from '../domain/runLimits.ts';
import type { RiskClass, RunOrigin } from '../domain/toolPolicy.ts';
import type { TurnEvent, TurnFailureCode, TurnStopReason } from '../contracts/assistantApi.ts';
import { LlmError, type LlmErrorKind, type LlmMessage, type LlmProvider, type LlmToolCallPart, type LlmTurn, type LlmUsage } from '../ports/llm.ts';
import type { ToolHost } from '../ports/tools.ts';
import type { ApprovalGate } from './approvals.ts';
import { notRunResults, runToolCalls } from './toolRunner.ts';
import { SYSTEM_PROMPT, userMessage, type LocalNow } from './turnContext.ts';

export type AgentTurnInput = {
  readonly turnId: string;
  readonly conversationId: string;
  readonly history: readonly LlmMessage[];
  readonly text: string;
  readonly origin: RunOrigin;
  readonly channel: RunChannel;
  readonly now: LocalNow;
  readonly signal?: AbortSignal;
};

export type AgentDeps = {
  readonly llm: LlmProvider;
  readonly model: string;
  readonly tools: ToolHost;
  /** The person's autonomy rules and the card store, bound to the tenant. */
  readonly approvals: ApprovalGate;
  readonly limits?: RunLimits;
  readonly emit: (event: TurnEvent) => void;
  readonly recordUsage: (usage: LlmUsage) => Promise<void>;
  /** Fresh random hex per model request: borders of data blocks. */
  readonly marker: () => string;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};

export type AgentTurnOutcome = {
  readonly status: 'completed' | 'failed';
  readonly stopReason: TurnStopReason | null;
  readonly failure: TurnFailureCode | null;
  /** History including this turn: user message, assistant turns, tool results. */
  readonly messages: readonly LlmMessage[];
  readonly text: string;
  readonly modelSteps: number;
  readonly toolCalls: number;
};

type Run = {
  readonly input: AgentTurnInput;
  readonly deps: AgentDeps;
  readonly limits: RunLimits;
  readonly signal: AbortSignal;
  readonly risks: ReadonlyMap<string, RiskClass>;
  messages: LlmMessage[];
  text: string;
  steps: number;
  toolCalls: number;
};

export async function runAgentTurn(input: AgentTurnInput, deps: AgentDeps): Promise<AgentTurnOutcome> {
  const limits = deps.limits ?? DEFAULT_RUN_LIMITS;
  const deadline = AbortSignal.timeout(limits.runMs[input.channel]);
  const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
  const risks = new Map(deps.tools.descriptors().map((d) => [d.name, d.risk] as const));
  const run: Run = {
    input, deps, limits, signal, risks,
    messages: [...input.history, userMessage(input.text, input.now, input.channel)],
    text: '', steps: 0, toolCalls: 0,
  };
  deps.emit({ type: 'turn_started', turnId: input.turnId, conversationId: input.conversationId });
  try {
    return finish(run, await loop(run));
  } catch (err) {
    if (!(err instanceof LlmError)) throw err;
    if (err.kind === 'cancelled' || signal.aborted) return finish(run, abortReason(run));
    return fail(run, failureOf(err.kind));
  }
}

async function loop(run: Run): Promise<TurnStopReason> {
  for (;;) {
    if (run.steps >= run.limits.maxModelSteps) return 'run_limit';
    run.steps += 1;
    const turn = await callModel(run);
    run.messages.push(turn.message);
    if (turn.stopReason === 'paused') continue;
    if (turn.stopReason !== 'tool_use') return stopReasonOf(turn);
    const calls = turn.message.parts.filter((p): p is LlmToolCallPart => p.type === 'tool_call');
    if (run.toolCalls + calls.length > run.limits.maxToolCalls) return 'run_limit';
    run.toolCalls += calls.length;
    const { turnId, conversationId, origin, channel } = run.input;
    const results = await runToolCalls({
      turnId, conversationId, origin, channel, approvals: run.deps.approvals, tools: run.deps.tools,
      risks: run.risks, limits: run.limits, signal: run.signal, marker: run.deps.marker(), emit: run.deps.emit,
    }, calls);
    run.messages.push({ role: 'user', parts: results });
    if (run.signal.aborted) return abortReason(run);
  }
}

/** One model call; re-issued on a retryable error while no text of this call went out. */
async function callModel(run: Run): Promise<LlmTurn> {
  for (let attempt = 0; ; attempt += 1) {
    let streamed = false;
    try {
      for await (const event of run.deps.llm.stream({
        model: run.deps.model, system: SYSTEM_PROMPT, messages: [...run.messages],
        tools: run.deps.tools.descriptors(), maxOutputTokens: run.limits.maxOutputTokens, signal: run.signal,
      })) {
        if (event.type === 'text_delta') {
          streamed = true;
          run.text += event.text;
          run.deps.emit({ type: 'text_delta', turnId: run.input.turnId, text: event.text });
          continue;
        }
        await run.deps.recordUsage(event.turn.usage);
        return event.turn;
      }
      throw new LlmError('malformed_output');
    } catch (err) {
      if (!(err instanceof LlmError) || !err.retryable || streamed || attempt >= run.limits.modelRetries) throw err;
      if (run.signal.aborted) throw new LlmError('cancelled');
      // The sleep rejects on abort: a stop or the deadline during the pause is a cancel.
      await run.deps.sleep(retryDelayMs(attempt + 1), run.signal).catch(() => {
        throw new LlmError('cancelled');
      });
    }
  }
}

function stopReasonOf(turn: LlmTurn): TurnStopReason {
  switch (turn.stopReason) {
    case 'max_tokens': return 'max_tokens';
    case 'refusal': return 'refusal';
    case 'context_exhausted': return 'context_exhausted';
    default: return 'end_turn';
  }
}

/** The person's cancel wins over the run's own deadline. */
function abortReason(run: Run): TurnStopReason {
  return run.input.signal?.aborted ? 'cancelled' : 'run_limit';
}

function finish(run: Run, stopReason: TurnStopReason): AgentTurnOutcome {
  closeOpenCalls(run.messages);
  run.deps.emit({ type: 'turn_completed', turnId: run.input.turnId, stopReason });
  return outcome(run, 'completed', stopReason, null);
}

/**
 * Calls left without a result (the run limit, an answer cut off) get a "not run" result:
 * the saved history is replayed next turn, and providers refuse a call with no result.
 */
function closeOpenCalls(messages: LlmMessage[]): void {
  const last = messages.at(-1);
  if (last?.role !== 'assistant') return;
  const open = last.parts.filter((p): p is LlmToolCallPart => p.type === 'tool_call');
  if (open.length > 0) messages.push({ role: 'user', parts: notRunResults(open) });
}

function fail(run: Run, failure: TurnFailureCode): AgentTurnOutcome {
  run.deps.emit({ type: 'turn_failed', turnId: run.input.turnId, error: failure });
  return outcome(run, 'failed', null, failure);
}

function outcome(run: Run, status: AgentTurnOutcome['status'], stopReason: TurnStopReason | null, failure: TurnFailureCode | null): AgentTurnOutcome {
  return { status, stopReason, failure, messages: run.messages, text: run.text, modelSteps: run.steps, toolCalls: run.toolCalls };
}

const FAILURES: Record<Exclude<LlmErrorKind, 'cancelled'>, TurnFailureCode> = {
  auth: 'model_auth',
  permission: 'model_auth',
  billing: 'model_billing',
  not_found: 'no_model',
  rate_limit: 'model_rate_limit',
  overloaded: 'model_unavailable',
  server: 'model_unavailable',
  connection: 'model_unavailable',
  timeout: 'model_unavailable',
  malformed_output: 'model_unavailable',
  endpoint_blocked: 'endpoint_blocked',
  invalid_request: 'internal',
  too_large: 'internal',
};

function failureOf(kind: LlmErrorKind): TurnFailureCode {
  return kind === 'cancelled' ? 'internal' : FAILURES[kind];
}
