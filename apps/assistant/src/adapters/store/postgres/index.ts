// The PostgreSQL store, wired for the composition root.
import type { MasterKeyring } from '../../crypto/masterKeys.ts';
import type { ApprovalStore } from '../../../ports/approvals.ts';
import type { AuditLog } from '../../../ports/auditLog.ts';
import type { CredentialStore, ModelProfileStore } from '../../../ports/credentials.ts';
import type { TenantDirectory } from '../../../ports/tenants.ts';
import type { UsageLedger } from '../../../ports/usageLedger.ts';
import { PgApprovalStore } from './approvals.ts';
import { PgAuditLog } from './auditLog.ts';
import { PgCredentialStore, PgModelProfileStore } from './credentials.ts';
import type { Database } from './database.ts';
import { FieldCipher } from './fieldCipher.ts';
import { TenantKeys } from './tenantKeys.ts';
import { PgTenantDirectory } from './tenants.ts';
import { PgUsageLedger } from './usageLedger.ts';

export type PostgresStore = {
  readonly tenants: TenantDirectory;
  readonly auditLog: AuditLog;
  readonly usageLedger: UsageLedger;
  readonly credentials: CredentialStore;
  readonly modelProfiles: ModelProfileStore;
  readonly approvals: ApprovalStore;
};

export function createPostgresStore(db: Database, keyring: MasterKeyring): PostgresStore {
  const keys = new TenantKeys(keyring);
  const cipher = new FieldCipher(keys);
  return {
    tenants: new PgTenantDirectory(db, keys),
    auditLog: new PgAuditLog(db, cipher),
    usageLedger: new PgUsageLedger(db),
    credentials: new PgCredentialStore(db, cipher),
    modelProfiles: new PgModelProfileStore(db),
    approvals: new PgApprovalStore(db, cipher),
  };
}

export { createPgDatabase, postgresReadiness } from './pgDatabase.ts';
export { loadMigrations, migrate, MigrationError } from './migrate.ts';
export { rewrapTenantKeys } from './tenantKeys.ts';
export type { Database } from './database.ts';
