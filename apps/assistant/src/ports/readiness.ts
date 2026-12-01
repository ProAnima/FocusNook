// A dependency the service needs before it can take traffic (database, queue, ...).
// Adapters implement it; `check` resolves to false (or throws) when the dependency is down.
export interface ReadinessCheck {
  readonly name: string;
  check(signal: AbortSignal): Promise<boolean>;
}
