// Forward-only SQL migrations from apps/assistant/migrations (NNNN_name.sql).
// All pending files apply in one transaction under an advisory lock, so two
// instances starting at once cannot both migrate. An applied file whose contents
// changed is refused: fix forward with a new migration instead.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { Database, SqlClient } from './database.ts';

const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 7_340_215; // arbitrary, unique to the assistant schema

export type Migration = { readonly version: string; readonly sql: string; readonly checksum: string };

export class MigrationError extends Error {
  readonly code: 'checksum_mismatch' | 'unknown_applied';
  readonly version: string;

  constructor(code: MigrationError['code'], version: string) {
    super(`migration ${version}: ${code}`);
    this.name = 'MigrationError';
    this.code = code;
    this.version = version;
  }
}

export async function loadMigrations(dir: URL): Promise<Migration[]> {
  const names = (await readdir(dir)).filter((name) => FILE_NAME.test(name)).sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(new URL(name, dir), 'utf8');
      const version = name.slice(0, -'.sql'.length);
      // Line endings normalized: a Windows checkout must not look like an edited migration.
      const checksum = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
      return { version, sql, checksum };
    }),
  );
}

async function appliedChecksums(client: SqlClient): Promise<Map<string, string>> {
  await client.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const rows = await client.query<{ version: string; checksum: string }>(
    'SELECT version, checksum FROM schema_migrations',
  );
  return new Map(rows.map((row) => [row.version, row.checksum]));
}

/** Applies pending migrations; returns the versions applied by this call. */
export function migrate(db: Database, migrations: readonly Migration[]): Promise<string[]> {
  return db.transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    const applied = await appliedChecksums(client);
    const known = new Set(migrations.map((m) => m.version));
    for (const version of applied.keys()) {
      if (!known.has(version)) throw new MigrationError('unknown_applied', version);
    }
    const done: string[] = [];
    for (const migration of migrations) {
      const checksum = applied.get(migration.version);
      if (checksum === migration.checksum) continue;
      if (checksum !== undefined) throw new MigrationError('checksum_mismatch', migration.version);
      await client.exec(migration.sql);
      await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
        migration.version,
        migration.checksum,
      ]);
      done.push(migration.version);
    }
    return done;
  });
}
