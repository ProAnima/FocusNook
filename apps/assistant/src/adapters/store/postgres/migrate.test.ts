import { afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase, MIGRATIONS_DIR } from '../../../../test/support/database.ts';
import type { Database } from './database.ts';
import { loadMigrations, migrate, MigrationError, type Migration } from './migrate.ts';

describe('migrate', () => {
  let db: Database | undefined;
  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it('loads numbered files in order and re-running applies nothing', async () => {
    const migrations = await loadMigrations(MIGRATIONS_DIR);
    expect(migrations.map((m) => m.version)[0]).toBe('0001_tenants');
    db = await createTestDatabase(); // already migrated once
    expect(await migrate(db, migrations)).toEqual([]);
  });

  it('refuses an applied migration whose contents changed', async () => {
    db = await createTestDatabase();
    const [first, ...rest] = await loadMigrations(MIGRATIONS_DIR);
    const edited: Migration = { ...(first as Migration), checksum: 'edited' };
    await expect(migrate(db, [edited, ...rest])).rejects.toMatchObject({
      code: 'checksum_mismatch',
      version: '0001_tenants',
    });
  });

  it('refuses a database migrated by a newer build', async () => {
    db = await createTestDatabase();
    await expect(migrate(db, [])).rejects.toBeInstanceOf(MigrationError);
  });

  it('applies new migrations after the existing ones', async () => {
    db = await createTestDatabase();
    const migrations = await loadMigrations(MIGRATIONS_DIR);
    const next: Migration = { version: '9999_probe', sql: 'CREATE TABLE probe (id int)', checksum: 'x' };
    expect(await migrate(db, [...migrations, next])).toEqual(['9999_probe']);
  });
});
