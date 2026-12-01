import { summarizeReadiness, type ReadinessReport } from '../domain/health.ts';
import type { ReadinessCheck } from '../ports/readiness.ts';

export type { ReadinessReport } from '../domain/health.ts';

// Runs every check in parallel; a check that throws or outlives the timeout counts as failed.
export async function checkReadiness(
  checks: readonly ReadinessCheck[],
  timeoutMs: number,
): Promise<ReadinessReport> {
  const outcomes = await Promise.all(
    checks.map(async (check) => ({ name: check.name, ok: await runCheck(check, timeoutMs) })),
  );
  return summarizeReadiness(outcomes);
}

async function runCheck(check: ReadinessCheck, timeoutMs: number): Promise<boolean> {
  const signal = AbortSignal.timeout(timeoutMs);
  const timedOut = new Promise<boolean>((resolve) => {
    signal.addEventListener('abort', () => resolve(false), { once: true });
  });
  try {
    return await Promise.race([check.check(signal), timedOut]);
  } catch {
    // expected: a failing dependency is reported as "not ready", not as a server error
    return false;
  }
}
