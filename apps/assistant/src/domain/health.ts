// Pure readiness rule: the service is ready only when every dependency check passed.

export type CheckOutcome = { readonly name: string; readonly ok: boolean };

export type ReadinessReport = { readonly ready: boolean; readonly failing: readonly string[] };

export function summarizeReadiness(outcomes: readonly CheckOutcome[]): ReadinessReport {
  const failing = outcomes.filter((outcome) => !outcome.ok).map((outcome) => outcome.name);
  return { ready: failing.length === 0, failing };
}
