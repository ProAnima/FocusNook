import type { ModelPurpose, ProviderKind, SecretValue } from '../domain/credentials.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { ProviderAccess } from './llmProviders.ts';

/** `invalid`: the provider rejected the key after it was saved (an `auth` error on a call). */
export type CredentialStatus = 'valid' | 'invalid';

/** What leaves the store for listing: everything except the key. */
export type CredentialSummary = {
  readonly id: string;
  readonly kind: ProviderKind;
  readonly baseUrl: string | null;
  /** Last characters of the key, e.g. `…a1B2` (domain/credentials.ts secretHint). */
  readonly hint: string;
  readonly status: CredentialStatus;
  readonly verifiedAt: Date;
  readonly createdAt: Date;
};

export type NewCredential = {
  readonly kind: ProviderKind;
  readonly apiKey: SecretValue;
  readonly baseUrl: string | null;
  readonly hint: string;
};

/** The tenant's provider keys, sealed with the tenant's data key. */
export interface CredentialStore {
  add(tenantId: TenantId, credential: NewCredential): Promise<CredentialSummary>;
  list(tenantId: TenantId): Promise<CredentialSummary[]>;
  /** Decrypts the key, for building a provider only. Null if there is no such credential. */
  access(tenantId: TenantId, credentialId: string): Promise<ProviderAccess | null>;
  markInvalid(tenantId: TenantId, credentialId: string): Promise<void>;
  /** Also drops the model profiles that used it. False if there was nothing to remove. */
  remove(tenantId: TenantId, credentialId: string): Promise<boolean>;
}

export type ModelProfile = {
  readonly purpose: ModelPurpose;
  readonly credentialId: string;
  readonly model: string;
  readonly updatedAt: Date;
};

export class UnknownCredentialError extends Error {
  constructor() {
    super('no such credential for this tenant');
    this.name = 'UnknownCredentialError';
  }

  get code(): string {
    return 'unknown_credential';
  }
}

/** Which credential and model the tenant uses for each purpose. */
export interface ModelProfileStore {
  /** Throws UnknownCredentialError if the credential is not this tenant's. */
  set(tenantId: TenantId, purpose: ModelPurpose, credentialId: string, model: string): Promise<ModelProfile>;
  list(tenantId: TenantId): Promise<ModelProfile[]>;
}
