// Risk classes and what a run may do without the person (ADR 0007). Anything else goes
// through an approval (domain/approval.ts); the person may widen this with autonomy rules.

export const RISK_CLASSES = ['read', 'draft', 'reversible', 'outbound', 'destructive'] as const;
export type RiskClass = (typeof RISK_CLASSES)[number];

export const RUN_ORIGINS = ['user', 'inbound'] as const;
/** `user`: the person asked. `inbound`: a mail, message or schedule started the run. */
export type RunOrigin = (typeof RUN_ORIGINS)[number];

/** A tool missing from the registry is treated as the riskiest class that can still run. */
export function riskOf(classes: ReadonlyMap<string, RiskClass>, tool: string): RiskClass {
  return classes.get(tool) ?? 'outbound';
}

/**
 * An autonomy rule the person switched on: "do `tool` without asking me". It applies to
 * runs the person started; to runs started by inbound content only if they said so.
 * Tenant data (table `autonomy_rules`, settings in AS-C5); never set by the model.
 */
export type AutonomyRule = {
  readonly tool: string;
  readonly allowInbound: boolean;
};

export type ToolDecision = 'run' | 'needs_approval';

/** Classes an autonomy rule can open. Destructive actions always ask. */
const RULE_CLASSES: ReadonlySet<RiskClass> = new Set(['reversible', 'outbound']);

/**
 * Defaults: from the person, read, draft and reversible changes run; anything that
 * leaves the account or destroys data waits for approval. From inbound content, reading
 * and drafting run (a draft never leaves the account); instructions inside a mail never
 * change or send anything on their own.
 */
export function decide(risk: RiskClass, origin: RunOrigin, tool = '', rules: readonly AutonomyRule[] = []): ToolDecision {
  if (byDefault(risk, origin)) return 'run';
  if (!RULE_CLASSES.has(risk)) return 'needs_approval';
  const rule = rules.find((r) => r.tool === tool);
  if (rule && (origin === 'user' || rule.allowInbound)) return 'run';
  return 'needs_approval';
}

function byDefault(risk: RiskClass, origin: RunOrigin): boolean {
  if (risk === 'read' || risk === 'draft') return true;
  return origin === 'user' && risk === 'reversible';
}

/** Reads may run in parallel; everything else runs one by one in the model's order. */
export function runsInParallel(risk: RiskClass): boolean {
  return risk === 'read';
}
