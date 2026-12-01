// The PostgreSQL store, wired for the composition root.
import type { MasterKeyring } from '../../crypto/masterKeys.ts';
import type { AuditLog } from '../../../ports/auditLog.ts';
import type { TenantDirectory } from '../../../ports/tenants.ts';
import type { UsageLedger } from '../../../ports/usageLedger.ts';
import { PgAuditLog } from './auditLog.ts';
import type { Database } from './database.ts';
import { FieldCipher } from './fieldCipher.ts';
import { TenantKeys } from './tenantKeys.ts';
import { PgTenantDirectory } from './tenants.ts';
import { PgUsageLedger } from './usageLedger.ts';

export type PostgresStore = {
  readonly tenants: TenantDirectory;
  readonly auditLog: AuditLog;
  readonly usageLedger: UsageLedger;
};

export function createPostgresStore(db: Database, keyring: MasterKeyring): PostgresStore {
  const keys = new TenantKeys(keyring);
  return {
    tenants: new PgTenantDirectory(db, keys),
    auditLog: new PgAuditLog(db, new FieldCipher(keys)),
    usageLedger: new PgUsageLedger(db),
  };
}

export { createPgDatabase, postgresReadiness } from './pgDatabase.ts';
export { loadMigrations, migrate, MigrationError } from './migrate.ts';
export { rewrapTenantKeys } from './tenantKeys.ts';
export type { Database } from './database.ts';
