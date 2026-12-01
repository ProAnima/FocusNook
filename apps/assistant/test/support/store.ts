// Store fixtures: keyrings and a migrated database with the PostgreSQL store on top.
import { generateKey } from '../../src/adapters/crypto/aead.ts';
import { createKeyring, type MasterKeyring } from '../../src/adapters/crypto/masterKeys.ts';
import type { Database } from '../../src/adapters/store/postgres/database.ts';
import { createPostgresStore, type PostgresStore } from '../../src/adapters/store/postgres/index.ts';
import { createTestDatabase } from './database.ts';

export function keyringOf(keys: Record<string, Uint8Array>, activeId: string): MasterKeyring {
  return createKeyring(new Map(Object.entries(keys)), activeId);
}

export function freshKeyring(id = 'k1'): MasterKeyring {
  return keyringOf({ [id]: generateKey() }, id);
}

export type StoreFixture = { db: Database; store: PostgresStore; keyring: MasterKeyring };

export async function createStoreFixture(keyring = freshKeyring()): Promise<StoreFixture> {
  const db = await createTestDatabase();
  return { db, store: createPostgresStore(db, keyring), keyring };
}
