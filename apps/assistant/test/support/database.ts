// Test databases for the PostgreSQL store, already migrated.
// Default: PGlite (PostgreSQL compiled to WASM, in memory) — no Docker needed locally.
// With ASSISTANT_TEST_DATABASE_URL set (CI), each call creates a throwaway database
// on that real server instead, so the same tests also run against production PostgreSQL.
import { randomUUID } from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import pg from 'pg';
import type { Database, Row, SqlClient } from '../../src/adapters/store/postgres/database.ts';
import { createPgDatabase } from '../../src/adapters/store/postgres/pgDatabase.ts';
import { loadMigrations, migrate } from '../../src/adapters/store/postgres/migrate.ts';

export const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

function pgliteClient(tx: Transaction): SqlClient {
  return {
    async query<R extends Row = Row>(sql: string, params: readonly unknown[] = []) {
      return (await tx.query<R>(sql, [...params])).rows;
    },
    async exec(sql: string) {
      await tx.exec(sql);
    },
  };
}

async function pgliteDatabase(): Promise<Database> {
  const lite = await PGlite.create();
  return {
    transaction: (work) => lite.transaction((tx) => work(pgliteClient(tx))),
    close: () => lite.close(),
  };
}

function failOnIdleError(err: Error): void {
  throw err;
}

async function adminExec(adminUrl: string, sql: string): Promise<void> {
  // CREATE/DROP DATABASE cannot run inside a transaction block: plain client, autocommit.
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function serverDatabase(adminUrl: string): Promise<Database> {
  const name = `fn_assistant_test_${randomUUID().replaceAll('-', '')}`;
  await adminExec(adminUrl, `CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = createPgDatabase(url.toString(), failOnIdleError);
  return {
    transaction: (work) => db.transaction(work),
    async close() {
      await db.close();
      await adminExec(adminUrl, `DROP DATABASE ${name} WITH (FORCE)`);
    },
  };
}

/** A fresh, migrated database. Close it in afterEach/afterAll. */
export async function createTestDatabase(): Promise<Database> {
  const url = process.env.ASSISTANT_TEST_DATABASE_URL;
  const db = url ? await serverDatabase(url) : await pgliteDatabase();
  await migrate(db, await loadMigrations(MIGRATIONS_DIR));
  return db;
}
