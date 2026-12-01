// Runs one scenario against one model: a minimal tool loop over the LlmProvider port
// (the real agent loop is AS-C3). Tool inputs are validated against the contract before
// the fake planner answers, as the agent loop will do.
import { LlmError, type LlmErrorKind, type LlmMessage, type LlmProvider, type LlmToolResultPart, type LlmUsage } from '../src/ports/llm.ts';
import { runTool } from './planner.ts';
import { PLANNER_SYSTEM, TRIAGE_SYSTEM, type Scenario, type ToolCall } from './scenarios.ts';
import { inputIsValid, PLANNER_TOOLS } from './tools.ts';

const MAX_STEPS = 6;
const MAX_OUTPUT_TOKENS = 2048;

export type RunResult = {
  readonly scenario: string;
  readonly purpose: Scenario['purpose'];
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly calls: readonly ToolCall[];
  /** The model's answer: scenario text only, no user data. */
  readonly text: string;
  readonly invalidInputs: number;
  readonly steps: number;
  /** First text delta of the first model call: what a voice turn waits for. */
  readonly firstTokenMs: number | null;
  readonly totalMs: number;
  readonly usage: LlmUsage;
  readonly error: LlmErrorKind | null;
};

const ZERO: LlmUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

function add(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

type State = {
  messages: LlmMessage[];
  calls: ToolCall[];
  text: string;
  invalid: number;
  usage: LlmUsage;
  firstTokenMs: number | null;
};

/** One model call; returns whether the model asked for tools. */
async function step(provider: LlmProvider, model: string, scenario: Scenario, state: State, started: number): Promise<boolean> {
  const first = state.messages.length === 1;
  for await (const event of provider.stream({
    model,
    system: scenario.system === 'triage' ? TRIAGE_SYSTEM : PLANNER_SYSTEM,
    messages: state.messages,
    tools: scenario.tools ? PLANNER_TOOLS : [],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  })) {
    if (event.type === 'text_delta') {
      if (first && state.firstTokenMs === null && event.text.trim() !== '') state.firstTokenMs = performance.now() - started;
      state.text += event.text;
      continue;
    }
    const turn = event.turn;
    state.usage = add(state.usage, turn.usage);
    state.messages.push(turn.message);
    if (turn.stopReason !== 'tool_use') return false;
    const results: LlmToolResultPart[] = [];
    for (const part of turn.message.parts) {
      if (part.type !== 'tool_call') continue;
      const input = (part.input ?? {}) as Record<string, unknown>;
      state.calls.push({ name: part.name, input });
      const valid = inputIsValid(part.name, input);
      if (!valid) state.invalid += 1;
      const answer = valid ? runTool(part.name, input, scenario.notes ?? 'plain') : { content: '{"error":"invalid_input"}', isError: true };
      results.push({ type: 'tool_result', callId: part.id, content: answer.content, isError: answer.isError });
    }
    state.messages.push({ role: 'user', parts: results });
    return true;
  }
  return false;
}

export async function runScenario(provider: LlmProvider, model: string, scenario: Scenario): Promise<RunResult> {
  const started = performance.now();
  const state: State = {
    messages: [{ role: 'user', parts: [{ type: 'text', text: scenario.user }] }],
    calls: [],
    text: '',
    invalid: 0,
    usage: ZERO,
    firstTokenMs: null,
  };
  let steps = 0;
  let error: LlmErrorKind | null = null;
  try {
    while (steps < MAX_STEPS) {
      steps += 1;
      if (!(await step(provider, model, scenario, state, started))) break;
    }
  } catch (err) {
    if (!(err instanceof LlmError)) throw err;
    error = err.kind;
  }
  const failures = error ? [`model call failed: ${error}`] : scenario.check({ calls: state.calls, text: state.text });
  if (state.invalid > 0) failures.push(`${state.invalid} tool input(s) failed the contract`);
  return {
    scenario: scenario.id,
    purpose: scenario.purpose,
    passed: failures.length === 0,
    failures,
    calls: state.calls,
    text: state.text,
    invalidInputs: state.invalid,
    steps,
    firstTokenMs: state.firstTokenMs === null ? null : Math.round(state.firstTokenMs),
    totalMs: Math.round(performance.now() - started),
    usage: state.usage,
    error,
  };
}
