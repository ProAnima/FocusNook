// Risk classes and the first policy step of the agent loop (ADR 0007). The full approval
// state machine is AS-C4; until then anything that needs approval is not run at all.

export const RISK_CLASSES = ['read', 'draft', 'reversible', 'outbound', 'destructive'] as const;
export type RiskClass = (typeof RISK_CLASSES)[number];

export const RUN_ORIGINS = ['user', 'inbound'] as const;
/** `user`: the person asked. `inbound`: a mail, message or schedule started the run. */
export type RunOrigin = (typeof RUN_ORIGINS)[number];

/** A tool missing from the registry is treated as the riskiest class that can still run. */
export function riskOf(classes: ReadonlyMap<string, RiskClass>, tool: string): RiskClass {
  return classes.get(tool) ?? 'outbound';
}

export type ToolDecision = 'run' | 'needs_approval';

/**
 * What the loop may do on its own. From the person: read, draft and reversible changes
 * run; anything that leaves the account or destroys data waits for approval. From
 * inbound content: only reading runs (instructions inside a mail never act).
 */
export function decide(risk: RiskClass, origin: RunOrigin): ToolDecision {
  if (origin === 'inbound') return risk === 'read' ? 'run' : 'needs_approval';
  return risk === 'outbound' || risk === 'destructive' ? 'needs_approval' : 'run';
}

/** Reads may run in parallel; everything else runs one by one in the model's order. */
export function runsInParallel(risk: RiskClass): boolean {
  return risk === 'read';
}
