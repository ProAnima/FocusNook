// A scripted LlmProvider for tests of the agent loop, policies and the attack set:
// tool calls, refusals, broken streams, slow streams for cancellation. No network.
import { setTimeout as sleep } from 'node:timers/promises';
import {
  LlmError,
  type LlmCapabilities,
  type LlmErrorKind,
  type LlmEvent,
  type LlmProvider,
  type LlmRequest,
  type LlmStopReason,
  type LlmTextPart,
  type LlmToolCallPart,
  type LlmTurn,
  type LlmUsage,
} from '../../ports/llm.ts';

export type FakeToolCall = { readonly name: string; readonly input: unknown; readonly id?: string };

export type FakeStep = {
  /** Text deltas, in order. */
  readonly text?: readonly string[];
  readonly toolCalls?: readonly FakeToolCall[];
  /** Default: `tool_use` when there are tool calls, else `end_turn`. */
  readonly stopReason?: LlmStopReason;
  readonly refusalCategory?: string | null;
  readonly usage?: Partial<LlmUsage>;
  /** Fail before the first delta (e.g. `auth`, `rate_limit`). */
  readonly fail?: LlmErrorKind;
  /** Fail after this many deltas: a stream that breaks mid-answer. */
  readonly breakAfterDeltas?: { readonly count: number; readonly kind: LlmErrorKind };
  /** Pause before each delta, to cancel a call while it streams. */
  readonly deltaDelayMs?: number;
};

/** A fixed list (one step per call) or a function that answers each request. */
export type FakeScript = readonly FakeStep[] | ((request: LlmRequest, call: number) => FakeStep);

export class FakeScriptExhaustedError extends Error {
  constructor(call: number) {
    super(`fake model has no step for call ${call}`);
    this.name = 'FakeScriptExhaustedError';
  }
}

export class FakeLlm implements LlmProvider {
  readonly id = 'fake';
  readonly capabilities: LlmCapabilities = { tools: true, promptCaching: false, reasoning: false };
  /** Every request received, in order: assert on what the core sent to the model. */
  readonly requests: LlmRequest[] = [];
  readonly #script: FakeScript;

  constructor(script: FakeScript) {
    this.#script = script;
  }

  stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    const call = this.requests.length;
    this.requests.push(request);
    const step = typeof this.#script === 'function' ? this.#script(request, call) : this.#script[call];
    if (!step) throw new FakeScriptExhaustedError(call);
    return play(step, call, request.signal);
  }
}

async function* play(step: FakeStep, call: number, signal: AbortSignal | undefined): AsyncGenerator<LlmEvent> {
  if (step.fail) throw new LlmError(step.fail);
  const deltas = step.text ?? [];
  for (const [index, text] of deltas.entries()) {
    if (step.breakAfterDeltas && index >= step.breakAfterDeltas.count) throw new LlmError(step.breakAfterDeltas.kind);
    await pause(step.deltaDelayMs ?? 0, signal);
    yield { type: 'text_delta', text };
  }
  if (step.breakAfterDeltas) throw new LlmError(step.breakAfterDeltas.kind);
  if (signal?.aborted) throw new LlmError('cancelled');
  yield { type: 'turn_complete', turn: turnOf(step, call) };
}

async function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) throw new LlmError('cancelled');
  try {
    await sleep(ms, undefined, signal === undefined ? {} : { signal });
  } catch {
    throw new LlmError('cancelled');
  }
}

function turnOf(step: FakeStep, call: number): LlmTurn {
  const text = (step.text ?? []).join('');
  const calls = step.toolCalls ?? [];
  const parts: (LlmTextPart | LlmToolCallPart)[] = text ? [{ type: 'text', text }] : [];
  calls.forEach((tool, index) => {
    parts.push({ type: 'tool_call', id: tool.id ?? `fake_call_${call}_${index}`, name: tool.name, input: tool.input });
  });
  const stopReason = step.stopReason ?? (calls.length > 0 ? 'tool_use' : 'end_turn');
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, ...step.usage };
  const turn: LlmTurn = { message: { role: 'assistant', parts }, stopReason, usage };
  return stopReason === 'refusal' ? { ...turn, refusalCategory: step.refusalCategory ?? null } : turn;
}
