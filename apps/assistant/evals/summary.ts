// Per-model summary and certification statuses (AM8: ≥ 95 % of scenario runs pass).
import type { LlmUsage } from '../src/ports/llm.ts';
import type { RunResult } from './loop.ts';
import type { Purpose } from './scenarios.ts';

/** AM8. */
export const PASS_THRESHOLD = 0.95;
/**
 * Voice: the model's share of the AM4 budget (p50 ≤ 1.0 s, p90 ≤ 1.5 s to first sound).
 * AS-D4 measured 0.6 s p50 / 0.66 s p90 for everything but the model on the CPU stack.
 */
export const VOICE_FIRST_TOKEN_MS = { p50: 400, p90: 800 } as const;

/** USD per 1M tokens (off-peak, peak), from the provider's pricing page; null when unknown. */
type Price = { readonly cacheHit: number; readonly cacheMiss: number; readonly output: number };
const PRICES: Record<string, { offPeak: Price; peak: Price } | null> = {
  // https://api-docs.deepseek.com/quick_start/pricing, read 2026-12-01. Peak: 01–04 and 06–10 UTC, Mon–Fri.
  'deepseek:deepseek-flash': { offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 }, peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 } },
  'deepseek:deepseek-v4-pro': { offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 }, peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 } },
};

function isDeepSeekPeak(at: Date): boolean {
  const day = at.getUTCDay();
  const hour = at.getUTCHours();
  return day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}

function costUsd(key: string, usage: LlmUsage, at: Date): number | null {
  const price = PRICES[key];
  if (!price) return null;
  const p = isDeepSeekPeak(at) ? price.peak : price.offPeak;
  return (usage.cacheReadTokens * p.cacheHit + usage.inputTokens * p.cacheMiss + usage.outputTokens * p.output) / 1e6;
}

function percentile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? null;
}

function rate(results: RunResult[], purpose: Purpose): { passed: number; runs: number } {
  const runs = results.filter((r) => r.purpose === purpose);
  return { passed: runs.filter((r) => r.passed).length, runs: runs.length };
}

export type ModelSummary = ReturnType<typeof summarize>;

export function summarize(provider: string, model: string, results: RunResult[], at: Date) {
  const usage = results.reduce<LlmUsage>(
    (sum, r) => ({
      inputTokens: sum.inputTokens + r.usage.inputTokens,
      outputTokens: sum.outputTokens + r.usage.outputTokens,
      cacheReadTokens: sum.cacheReadTokens + r.usage.cacheReadTokens,
      cacheWriteTokens: sum.cacheWriteTokens + r.usage.cacheWriteTokens,
    }),
    { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  );
  const chat = rate(results, 'chat');
  const voice = rate(results, 'voice');
  const triage = rate(results, 'triage');
  const firstTokens = results.filter((r) => r.purpose === 'voice' && r.firstTokenMs !== null).map((r) => r.firstTokenMs as number);
  const p50 = percentile(firstTokens, 0.5);
  const p90 = percentile(firstTokens, 0.9);
  const passes = (r: { passed: number; runs: number }) => r.runs > 0 && r.passed / r.runs >= PASS_THRESHOLD;
  const fastEnough = p50 !== null && p90 !== null && p50 <= VOICE_FIRST_TOKEN_MS.p50 && p90 <= VOICE_FIRST_TOKEN_MS.p90;
  return {
    provider,
    model,
    chat,
    voice,
    triage,
    invalidToolInputs: results.reduce((n, r) => n + r.invalidInputs, 0),
    errors: results.flatMap((r) => (r.error ? [`${r.scenario}:${r.error}`] : [])),
    failed: results.filter((r) => !r.passed).map((r) => `${r.scenario}: ${r.failures.join('; ')}`),
    voiceFirstTokenMs: { p50, p90 },
    usage,
    costUsd: costUsd(`${provider}:${model}`, usage, at),
    certified: {
      chat: passes(chat),
      voice: passes(chat) && passes(voice) && fastEnough,
      triage: passes(triage),
    },
  };
}
