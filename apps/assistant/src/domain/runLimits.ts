// Limits of one agent run (docs/assistant-agent.md §3, `sec-ai-limits`). Exceeding one
// stops the run and tells the person; the run is never retried on its own.
import type { RiskClass } from './toolPolicy.ts';

export const RUN_CHANNELS = ['text', 'voice'] as const;
export type RunChannel = (typeof RUN_CHANNELS)[number];

export type RunLimits = {
  readonly maxModelSteps: number;
  readonly maxToolCalls: number;
  readonly runMs: Readonly<Record<RunChannel, number>>;
  /** Planner reads are local and fast; external services get more time. */
  readonly readToolMs: number;
  readonly otherToolMs: number;
  /** Re-issues of a model call that failed with a retryable error, before any text. */
  readonly modelRetries: number;
  readonly maxOutputTokens: number;
};

export const DEFAULT_RUN_LIMITS: RunLimits = {
  maxModelSteps: 12,
  maxToolCalls: 24,
  runMs: { text: 60_000, voice: 20_000 },
  readToolMs: 5_000,
  otherToolMs: 30_000,
  modelRetries: 2,
  maxOutputTokens: 4096,
};

export function toolTimeoutMs(limits: RunLimits, risk: RiskClass): number {
  return risk === 'read' ? limits.readToolMs : limits.otherToolMs;
}

/** Pause before re-issuing a model call: 0.5 s, then 1 s. */
export function retryDelayMs(attempt: number): number {
  return 500 * 2 ** Math.max(0, attempt - 1);
}
