// UsageLedger on PostgreSQL: counters only, no content.
import type { TenantId } from '../../../domain/tenant.ts';
import type { UsageKind, UsageLedger, UsageRecord, UsageTotal } from '../../../ports/usageLedger.ts';
import { withTenant, type Database } from './database.ts';

// Sums are cast to float8 so both drivers return numbers (bigint differs between them).
type TotalRow = {
  kind: UsageKind;
  provider: string;
  model: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  audio_ms: number;
};

export class PgUsageLedger implements UsageLedger {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  record(tenantId: TenantId, usage: UsageRecord, occurredAt: Date): Promise<void> {
    return withTenant(this.#db, tenantId, async (client) => {
      await client.query(
        `INSERT INTO usage_ledger (tenant_id, kind, provider, model, input_tokens, output_tokens,
           cache_read_tokens, cache_write_tokens, audio_ms, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          tenantId, usage.kind, usage.provider, usage.model, usage.inputTokens, usage.outputTokens,
          usage.cacheReadTokens, usage.cacheWriteTokens, usage.audioMs, occurredAt,
        ],
      );
    });
  }

  totalsSince(tenantId: TenantId, since: Date): Promise<UsageTotal[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<TotalRow>(
        `SELECT kind, provider, model, count(*)::float8 AS calls,
           sum(input_tokens)::float8 AS input_tokens, sum(output_tokens)::float8 AS output_tokens,
           sum(cache_read_tokens)::float8 AS cache_read_tokens,
           sum(cache_write_tokens)::float8 AS cache_write_tokens, sum(audio_ms)::float8 AS audio_ms
         FROM usage_ledger WHERE tenant_id = $1 AND occurred_at >= $2
         GROUP BY kind, provider, model ORDER BY kind, provider, model`,
        [tenantId, since],
      );
      return rows.map((row) => ({
        kind: row.kind,
        provider: row.provider,
        model: row.model,
        calls: row.calls,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        cacheReadTokens: row.cache_read_tokens,
        cacheWriteTokens: row.cache_write_tokens,
        audioMs: row.audio_ms,
      }));
    });
  }
}
