// CredentialStore and ModelProfileStore on PostgreSQL. The key is sealed with the
// tenant's data key and leaves the store only through access(), for the provider call.
import { SecretValue, type ModelPurpose, type ProviderKind } from '../../../domain/credentials.ts';
import type { TenantId } from '../../../domain/tenant.ts';
import {
  UnknownCredentialError,
  type CredentialStatus,
  type CredentialStore,
  type CredentialSummary,
  type ModelProfile,
  type ModelProfileStore,
  type NewCredential,
} from '../../../ports/credentials.ts';
import type { ProviderAccess } from '../../../ports/llmProviders.ts';
import { asBytes, withTenant, type Database } from './database.ts';
import type { FieldCipher } from './fieldCipher.ts';

const SECRET = 'provider_credentials.secret';
const SUMMARY = 'id::text AS id, kind, base_url, secret_hint, status, verified_at, created_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SummaryRow = {
  id: string;
  kind: ProviderKind;
  base_url: string | null;
  secret_hint: string;
  status: CredentialStatus;
  verified_at: Date;
  created_at: Date;
};

function toSummary(row: SummaryRow): CredentialSummary {
  return {
    id: row.id,
    kind: row.kind,
    baseUrl: row.base_url,
    hint: row.secret_hint,
    status: row.status,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
  };
}

export class PgCredentialStore implements CredentialStore {
  readonly #db: Database;
  readonly #cipher: FieldCipher;

  constructor(db: Database, cipher: FieldCipher) {
    this.#db = db;
    this.#cipher = cipher;
  }

  add(tenantId: TenantId, credential: NewCredential): Promise<CredentialSummary> {
    return withTenant(this.#db, tenantId, async (client) => {
      const secret = await this.#cipher.seal(client, tenantId, SECRET, credential.apiKey.reveal());
      const rows = await client.query<SummaryRow>(
        `INSERT INTO provider_credentials (tenant_id, kind, base_url, secret, secret_hint, status, verified_at)
         VALUES ($1, $2, $3, $4, $5, 'valid', now()) RETURNING ${SUMMARY}`,
        [tenantId, credential.kind, credential.baseUrl, secret, credential.hint],
      );
      if (!rows[0]) throw new Error('insert returned no row');
      return toSummary(rows[0]);
    });
  }

  list(tenantId: TenantId): Promise<CredentialSummary[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<SummaryRow>(
        `SELECT ${SUMMARY} FROM provider_credentials WHERE tenant_id = $1 ORDER BY created_at, id`,
        [tenantId],
      );
      return rows.map(toSummary);
    });
  }

  access(tenantId: TenantId, credentialId: string): Promise<ProviderAccess | null> {
    if (!UUID.test(credentialId)) return Promise.resolve(null);
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<{ kind: ProviderKind; base_url: string | null; secret: unknown }>(
        'SELECT kind, base_url, secret FROM provider_credentials WHERE tenant_id = $1 AND id = $2',
        [tenantId, credentialId],
      );
      const row = rows[0];
      if (!row) return null;
      const apiKey = await this.#cipher.open(client, tenantId, SECRET, asBytes(row.secret));
      return { kind: row.kind, baseUrl: row.base_url, apiKey: new SecretValue(apiKey) };
    });
  }

  async markInvalid(tenantId: TenantId, credentialId: string): Promise<void> {
    if (!UUID.test(credentialId)) return;
    await withTenant(this.#db, tenantId, (client) =>
      client.query("UPDATE provider_credentials SET status = 'invalid' WHERE tenant_id = $1 AND id = $2", [
        tenantId,
        credentialId,
      ]),
    );
  }

  async remove(tenantId: TenantId, credentialId: string): Promise<boolean> {
    if (!UUID.test(credentialId)) return false;
    const rows = await withTenant(this.#db, tenantId, (client) =>
      client.query('DELETE FROM provider_credentials WHERE tenant_id = $1 AND id = $2 RETURNING id', [tenantId, credentialId]),
    );
    return rows.length > 0;
  }
}

type ProfileRow = { purpose: ModelPurpose; credential_id: string; model: string; updated_at: Date };
const PROFILE = 'purpose, credential_id::text AS credential_id, model, updated_at';

function toProfile(row: ProfileRow): ModelProfile {
  return { purpose: row.purpose, credentialId: row.credential_id, model: row.model, updatedAt: row.updated_at };
}

export class PgModelProfileStore implements ModelProfileStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  set(tenantId: TenantId, purpose: ModelPurpose, credentialId: string, model: string): Promise<ModelProfile> {
    if (!UUID.test(credentialId)) return Promise.reject(new UnknownCredentialError());
    return withTenant(this.#db, tenantId, async (client) => {
      // Under row-level security another tenant's credential is simply not there.
      const owned = await client.query('SELECT 1 FROM provider_credentials WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        credentialId,
      ]);
      if (owned.length === 0) throw new UnknownCredentialError();
      const rows = await client.query<ProfileRow>(
        `INSERT INTO model_profiles (tenant_id, purpose, credential_id, model) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, purpose)
         DO UPDATE SET credential_id = EXCLUDED.credential_id, model = EXCLUDED.model, updated_at = now()
         RETURNING ${PROFILE}`,
        [tenantId, purpose, credentialId, model],
      );
      if (!rows[0]) throw new Error('upsert returned no row');
      return toProfile(rows[0]);
    });
  }

  list(tenantId: TenantId): Promise<ModelProfile[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<ProfileRow>(
        `SELECT ${PROFILE} FROM model_profiles WHERE tenant_id = $1 ORDER BY purpose`,
        [tenantId],
      );
      return rows.map(toProfile);
    });
  }
}
