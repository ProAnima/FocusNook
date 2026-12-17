// Runs the tool calls of one model turn (docs/assistant-agent.md §3): every input is
// checked against its schema first; the policy and the person's autonomy rules decide
// what may run now, the rest becomes an approval card (ADR 0007); reads run in
// parallel, other calls one by one in the model's order; each call has a timeout;
// results go back to the model as data blocks, errors as codes from our code.
import { dataBlock } from '../domain/dataBlock.ts';
import { toolTimeoutMs, type RunChannel, type RunLimits } from '../domain/runLimits.ts';
import { decide, riskOf, runsInParallel, type RiskClass, type RunOrigin } from '../domain/toolPolicy.ts';
import type { ToolOutcome, TurnEvent } from '../contracts/assistantApi.ts';
import type { LlmToolCallPart, LlmToolResultPart } from '../ports/llm.ts';
import type { ToolErrorCode, ToolHost, ToolResult } from '../ports/tools.ts';
import { approvalView, type ApprovalGate } from './approvals.ts';

export type ToolRunContext = {
  readonly turnId: string;
  readonly conversationId: string;
  readonly origin: RunOrigin;
  readonly channel: RunChannel;
  readonly approvals: ApprovalGate;
  readonly tools: ToolHost;
  readonly risks: ReadonlyMap<string, RiskClass>;
  readonly limits: RunLimits;
  readonly signal: AbortSignal;
  readonly marker: string;
  readonly emit: (event: TurnEvent) => void;
};

type Planned = { readonly call: LlmToolCallPart; readonly risk: RiskClass };

export async function runToolCalls(ctx: ToolRunContext, calls: readonly LlmToolCallPart[]): Promise<LlmToolResultPart[]> {
  const planned = calls.map((call) => ({ call, risk: riskOf(ctx.risks, call.name) }));
  const results = new Map<string, LlmToolResultPart>();
  const reads = planned.filter((p) => runsInParallel(p.risk));
  await Promise.all(reads.map(async (p) => results.set(p.call.id, await runOne(ctx, p))));
  for (const p of planned) {
    if (results.has(p.call.id)) continue;
    results.set(p.call.id, await runOne(ctx, p));
  }
  return planned.map((p) => results.get(p.call.id)!);
}

async function runOne(ctx: ToolRunContext, { call, risk }: Planned): Promise<LlmToolResultPart> {
  ctx.emit({ type: 'tool_started', turnId: ctx.turnId, callId: call.id, tool: call.name.slice(0, 64), riskClass: risk });
  const result = await execute(ctx, call, risk);
  ctx.emit({ type: 'tool_finished', turnId: ctx.turnId, callId: call.id, outcome: outcomeOf(result) });
  if (result.ok) {
    return { type: 'tool_result', callId: call.id, content: dataBlock(`tool:${call.name}`, result.content, ctx.marker), isError: false };
  }
  return { type: 'tool_result', callId: call.id, content: errorText(result.code), isError: true };
}

async function execute(ctx: ToolRunContext, call: LlmToolCallPart, risk: RiskClass): Promise<ToolResult> {
  if (ctx.signal.aborted) return { ok: false, code: 'cancelled' };
  if (!ctx.tools.descriptors().some((d) => d.name === call.name)) return { ok: false, code: 'unknown_tool' };
  if (!ctx.tools.validate(call.name, call.input)) return { ok: false, code: 'invalid_input' };
  if (decide(risk, ctx.origin, call.name, ctx.approvals.rules) === 'needs_approval') return propose(ctx, call, risk);
  const timeout = AbortSignal.timeout(toolTimeoutMs(ctx.limits, risk));
  const signal = AbortSignal.any([ctx.signal, timeout]);
  try {
    const result = await ctx.tools.call(call.name, call.input, signal);
    if (!result.ok && signal.aborted) return { ok: false, code: ctx.signal.aborted ? 'cancelled' : 'timeout' };
    return result;
  } catch {
    if (ctx.signal.aborted) return { ok: false, code: 'cancelled' };
    return { ok: false, code: timeout.aborted ? 'timeout' : 'failed' };
  }
}

/** Opens a card for the person; the call itself does not run in this turn. */
async function propose(ctx: ToolRunContext, call: LlmToolCallPart, riskClass: RiskClass): Promise<ToolResult> {
  try {
    const approval = await ctx.approvals.propose({
      conversationId: ctx.conversationId, turnId: ctx.turnId, tool: call.name, input: call.input,
      riskClass, origin: ctx.origin, channel: ctx.channel,
    });
    ctx.emit({ type: 'approval_requested', turnId: ctx.turnId, approval: approvalView(approval) });
    return { ok: false, code: 'awaiting_approval' };
  } catch {
    return { ok: false, code: 'failed' };
  }
}

function outcomeOf(result: ToolResult): ToolOutcome {
  if (result.ok) return 'ok';
  return result.code === 'awaiting_approval' ? 'awaiting_approval' : 'error';
}

/** Short, fixed texts: never the raw answer of a third-party service. */
const ERROR_TEXT: Record<ToolErrorCode, string> = {
  invalid_input: 'invalid_input: the arguments do not match the tool schema; fix them and call again.',
  not_found: 'not_found: no such record; list the records to get a valid id.',
  conflict: 'conflict: the record changed meanwhile; read it again before changing it.',
  unavailable: 'unavailable: the service did not answer; tell the person and do not retry now.',
  timeout: 'timeout: the tool took too long; tell the person.',
  cancelled: 'cancelled: the person stopped the run.',
  awaiting_approval: 'awaiting_approval: this action needs the person to confirm it in the FocusNook app; it has not been done.',
  unknown_tool: 'unknown_tool: no such tool.',
  failed: 'failed: the tool failed; tell the person.',
};

const NOT_RUN = 'not_run: the run limit was reached before this call; it was not made. Tell the person what is left to do.';

/** Results for calls that were never made, so every call in the history has its result. */
export function notRunResults(calls: readonly LlmToolCallPart[]): LlmToolResultPart[] {
  return calls.map((call) => ({ type: 'tool_result', callId: call.id, content: NOT_RUN, isError: true }));
}

function errorText(code: ToolErrorCode): string {
  return ERROR_TEXT[code];
}
