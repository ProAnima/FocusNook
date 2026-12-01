// Metric AM5, database side: every table that carries tenant_id has row-level
// security with a policy, and the tenant role can reach it. A new table with
// tenant data that forgets RLS fails here. (Code side: `pg` is allowed only in
// src/adapters/store — eslint.boundaries.js — and scripts/metrics.py counts SQL
// outside it.)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/adapters/store/postgres/database.ts';
import { createTestDatabase } from '../support/database.ts';

type TableInfo = { name: string; rls: boolean; policies: number; tenant_can_select: boolean };

describe('AM5: tenant tables are isolated by the database', () => {
  let db: Database;
  let tables: TableInfo[];

  beforeAll(async () => {
    db = await createTestDatabase();
    tables = await db.transaction((client) =>
      client.query<TableInfo>(
        `SELECT c.relname AS name, c.relrowsecurity AS rls,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
           has_table_privilege('assistant_tenant', c.oid, 'SELECT') AS tenant_can_select
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
         WHERE c.relkind = 'r'
         ORDER BY c.relname`,
      ),
    );
  });

  afterAll(() => db.close());

  it('finds the tenant tables', () => {
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['audit_log', 'tenant_keys', 'usage_ledger']));
  });

  it('every tenant table has row-level security and a policy', () => {
    const unprotected = tables.filter((t) => !t.rls || t.policies === 0).map((t) => t.name);
    expect(unprotected).toEqual([]);
  });

  it('every tenant table is reachable from the tenant role', () => {
    expect(tables.filter((t) => !t.tenant_can_select).map((t) => t.name)).toEqual([]);
  });
});
