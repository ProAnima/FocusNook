// Use cases: the user connects their own model provider (BYO, ADR 0004) and picks a model
// per purpose. A key is checked by a cheap call before it is stored, stored sealed, and
// never returned: callers get CredentialSummary (a hint of the key) and model ids.
import {
  parseCredentialInput,
  parseModelName,
  parseModelPurpose,
  secretHint,
  type ModelPurpose,
} from '../domain/credentials.ts';
import type { TenantId } from '../domain/tenant.ts';
import type { AuditLog } from '../ports/auditLog.ts';
import type { CredentialStore, CredentialSummary, ModelProfile, ModelProfileStore } from '../ports/credentials.ts';
import { LlmError, type LlmErrorKind, type LlmProvider } from '../ports/llm.ts';
import type { LlmProviders } from '../ports/llmProviders.ts';

export type CredentialDeps = {
  readonly credentials: CredentialStore;
  readonly modelProfiles: ModelProfileStore;
  readonly llm: LlmProviders;
  readonly auditLog: AuditLog;
};

/** The provider did not accept the key or the endpoint; `reason` says why (auth, endpoint_blocked …). */
export class CredentialRejectedError extends Error {
  readonly reason: LlmErrorKind;

  constructor(reason: LlmErrorKind) {
    super(`credential rejected: ${reason}`);
    this.name = 'CredentialRejectedError';
    this.reason = reason;
  }

  get code(): string {
    return `credential_${this.reason}`;
  }
}

export class ModelProfileInputError extends Error {
  readonly field: 'purpose' | 'model';

  constructor(field: 'purpose' | 'model') {
    super(`invalid model profile field: ${field}`);
    this.name = 'ModelProfileInputError';
    this.field = field;
  }

  get code(): string {
    return `invalid_${this.field}`;
  }
}

export type AddedCredential = { readonly credential: CredentialSummary; readonly models: readonly string[] };

/** Throws CredentialInputError (bad input) or CredentialRejectedError (the provider said no). */
export async function addCredential(
  deps: CredentialDeps,
  tenantId: TenantId,
  raw: { kind: unknown; apiKey: unknown; baseUrl?: unknown },
  signal?: AbortSignal,
): Promise<AddedCredential> {
  const input = parseCredentialInput(raw);
  let models: string[];
  try {
    models = await deps.llm.listModels(input, signal);
  } catch (err) {
    if (!(err instanceof LlmError)) throw err;
    await deps.auditLog.record(tenantId, { actor: 'user', action: 'credential.add', outcome: 'failed', targetKind: input.kind });
    throw new CredentialRejectedError(err.kind);
  }
  const credential = await deps.credentials.add(tenantId, { ...input, hint: secretHint(input.apiKey) });
  await deps.auditLog.record(tenantId, {
    actor: 'user', action: 'credential.add', outcome: 'ok', targetKind: 'credential', targetId: credential.id,
  });
  return { credential, models };
}

export function listCredentials(deps: CredentialDeps, tenantId: TenantId): Promise<CredentialSummary[]> {
  return deps.credentials.list(tenantId);
}

export async function removeCredential(deps: CredentialDeps, tenantId: TenantId, credentialId: string): Promise<boolean> {
  const removed = await deps.credentials.remove(tenantId, credentialId);
  if (removed) {
    await deps.auditLog.record(tenantId, {
      actor: 'user', action: 'credential.remove', outcome: 'ok', targetKind: 'credential', targetId: credentialId,
    });
  }
  return removed;
}

/** Throws ModelProfileInputError or UnknownCredentialError (not this tenant's credential). */
export async function setModelProfile(
  deps: CredentialDeps,
  tenantId: TenantId,
  raw: { purpose: unknown; credentialId: string; model: unknown },
): Promise<ModelProfile> {
  const purpose = parseModelPurpose(raw.purpose);
  if (!purpose) throw new ModelProfileInputError('purpose');
  const model = parseModelName(raw.model);
  if (!model) throw new ModelProfileInputError('model');
  const profile = await deps.modelProfiles.set(tenantId, purpose, raw.credentialId, model);
  await deps.auditLog.record(tenantId, {
    actor: 'user', action: 'model_profile.set', outcome: 'ok', targetKind: 'model_profile', targetId: purpose,
  });
  return profile;
}

export function listModelProfiles(deps: CredentialDeps, tenantId: TenantId): Promise<ModelProfile[]> {
  return deps.modelProfiles.list(tenantId);
}

export type ResolvedModel = { readonly provider: LlmProvider; readonly model: string; readonly credentialId: string };

/**
 * The provider and model for a purpose; `voice` and `triage` fall back to `chat` (one model
 * for everything). Null when the user has connected nothing: the assistant is unavailable.
 */
export async function resolveModel(deps: CredentialDeps, tenantId: TenantId, purpose: ModelPurpose): Promise<ResolvedModel | null> {
  const profiles = await deps.modelProfiles.list(tenantId);
  const profile = profiles.find((p) => p.purpose === purpose) ?? profiles.find((p) => p.purpose === 'chat');
  if (!profile) return null;
  const access = await deps.credentials.access(tenantId, profile.credentialId);
  if (!access) return null;
  return { provider: deps.llm.create(access), model: profile.model, credentialId: profile.credentialId };
}
