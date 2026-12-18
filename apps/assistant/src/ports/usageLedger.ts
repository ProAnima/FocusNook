import type { TenantId } from '../domain/tenant.ts';

export const USAGE_KINDS = ['llm', 'stt', 'tts'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export type UsageCounters = {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly audioMs: number;
};

/** One billable call to a model or speech provider (the user's own key under BYO). */
export type UsageRecord = UsageCounters & {
  readonly kind: UsageKind;
  readonly provider: string;
  readonly model: string;
};

export type UsageTotal = UsageRecord & { readonly calls: number };

export interface UsageLedger {
  /**
   * `occurredAt` comes from the app clock, the same one the daily quota reads
   * (a database default would be a second clock that the quota cannot see).
   */
  record(tenantId: TenantId, usage: UsageRecord, occurredAt: Date): Promise<void>;
  /** Totals per kind, provider and model since the given moment. */
  totalsSince(tenantId: TenantId, since: Date): Promise<UsageTotal[]>;
}
