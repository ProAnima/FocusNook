// AS-C2 use cases on the real store (PGlite) with a fake provider factory: a key is
// checked before it is stored, never comes back out, and never reaches the log.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStoreFixture, type StoreFixture } from '../../test/support/store.ts';
import { FakeLlm } from '../adapters/llm/fake.ts';
import { CredentialInputError } from '../domain/credentials.ts';
import { createLogger } from '../log/logger.ts';
import { UnknownCredentialError } from '../ports/credentials.ts';
import { LlmError, type LlmErrorKind } from '../ports/llm.ts';
import type { LlmProviders, ProviderAccess } from '../ports/llmProviders.ts';
import type { Tenant } from '../ports/tenants.ts';
import {
  addCredential,
  CredentialRejectedError,
  listCredentials,
  ModelProfileInputError,
  removeCredential,
  resolveModel,
  setModelProfile,
  type CredentialDeps,
} from './credentials.ts';

const KEY = 'sk-proj-live-looking-key-0123456789abcdef';

/** Accepts KEY only; a configured failure kind replaces the check. */
function fakeProviders(fail?: LlmErrorKind): LlmProviders & { checked: ProviderAccess[] } {
  const checked: ProviderAccess[] = [];
  return {
    checked,
    create: () => new FakeLlm([{ text: ['ok'] }]),
    listModels(access) {
      checked.push(access);
      if (fail) return Promise.reject(new LlmError(fail));
      return access.apiKey.reveal() === KEY ? Promise.resolve(['gpt-5.1', 'gpt-5.1-mini']) : Promise.reject(new LlmError('auth', 401));
    },
  };
}

async function rejection(run: Promise<unknown>): Promise<Error> {
  try {
    await run;
  } catch (err) {
    if (err instanceof Error) return err;
  }
  throw new Error('expected a rejection');
}

describe('credential use cases', () => {
  let fx: StoreFixture;
  let tenant: Tenant;
  let deps: CredentialDeps;

  function withProviders(llm: LlmProviders): CredentialDeps {
    return { credentials: fx.store.credentials, modelProfiles: fx.store.modelProfiles, auditLog: fx.store.auditLog, llm };
  }

  beforeEach(async () => {
    fx = await createStoreFixture();
    tenant = await fx.store.tenants.ensure('user-a');
    deps = withProviders(fakeProviders());
  });

  afterEach(() => fx.db.close());

  it('checks the key, stores it and returns only a summary and the model ids', async () => {
    const added = await addCredential(deps, tenant.id, { kind: 'openai', apiKey: KEY });
    expect(added.models).toEqual(['gpt-5.1', 'gpt-5.1-mini']);
    expect(added.credential).toMatchObject({ kind: 'openai', hint: '…cdef', status: 'valid' });
    expect(JSON.stringify(added)).not.toContain(KEY);
    expect(JSON.stringify(await listCredentials(deps, tenant.id))).not.toContain(KEY);
    const audit = await fx.store.auditLog.recent(tenant.id, 5);
    expect(audit[0]).toMatchObject({ action: 'credential.add', outcome: 'ok', targetId: added.credential.id });
  });

  it('a key the provider rejects is not stored, and the error does not carry it', async () => {
    const err = await rejection(addCredential(deps, tenant.id, { kind: 'openai', apiKey: `${KEY}-wrong` }));
    expect(err).toBeInstanceOf(CredentialRejectedError);
    expect((err as CredentialRejectedError).reason).toBe('auth');
    expect(JSON.stringify({ message: err.message, stack: err.stack, err })).not.toContain(KEY);
    expect(await listCredentials(deps, tenant.id)).toEqual([]);
    expect((await fx.store.auditLog.recent(tenant.id, 1))[0]).toMatchObject({ action: 'credential.add', outcome: 'failed' });
  });

  it('a blocked endpoint is rejected with that reason', async () => {
    const blocked = withProviders(fakeProviders('endpoint_blocked'));
    const raw = { kind: 'openai_compatible', apiKey: KEY, baseUrl: 'https://intranet.example.com/v1' };
    const err = await rejection(addCredential(blocked, tenant.id, raw));
    expect(err).toMatchObject({ reason: 'endpoint_blocked', code: 'credential_endpoint_blocked' });
  });

  it('bad input never reaches the provider', async () => {
    const providers = fakeProviders();
    const err = await rejection(addCredential(withProviders(providers), tenant.id, { kind: 'openai_compatible', apiKey: KEY, baseUrl: 'http://10.0.0.1/v1' }));
    expect(err).toBeInstanceOf(CredentialInputError);
    expect(providers.checked).toEqual([]);
  });

  it('nothing of the key reaches the log, whatever gets logged', async () => {
    const lines: string[] = [];
    const log = createLogger('info', { write: (chunk: string) => void lines.push(chunk) });
    const added = await addCredential(deps, tenant.id, { kind: 'openai', apiKey: KEY });
    const access = await fx.store.credentials.access(tenant.id, added.credential.id);
    const err = await rejection(addCredential(deps, tenant.id, { kind: 'openai', apiKey: `${KEY}-wrong` }));
    log.info({ added, access, credential: access }, 'credential added');
    log.warn({ err, access: { ...access } }, 'credential rejected');
    // Deeper than the redaction paths and under a field name nobody listed: SecretValue itself.
    log.info({ a: { b: { c: { d: access?.apiKey } } } }, 'deep');
    const output = lines.join('');
    expect(output).not.toContain(KEY);
    expect(output).toContain(added.credential.id);
  });

  it('model profiles: voice and triage fall back to chat; nothing connected → null', async () => {
    expect(await resolveModel(deps, tenant.id, 'chat')).toBeNull();
    const { credential } = await addCredential(deps, tenant.id, { kind: 'openai', apiKey: KEY });
    await setModelProfile(deps, tenant.id, { purpose: 'chat', credentialId: credential.id, model: 'gpt-5.1' });
    expect(await resolveModel(deps, tenant.id, 'voice')).toMatchObject({ model: 'gpt-5.1', credentialId: credential.id });
    await setModelProfile(deps, tenant.id, { purpose: 'voice', credentialId: credential.id, model: 'gpt-5.1-mini' });
    const voice = await resolveModel(deps, tenant.id, 'voice');
    expect(voice?.model).toBe('gpt-5.1-mini');
    expect(voice?.provider.id).toBe('fake');
  });

  it('profile input is validated and a foreign credential is unknown', async () => {
    const { credential } = await addCredential(deps, tenant.id, { kind: 'openai', apiKey: KEY });
    await expect(setModelProfile(deps, tenant.id, { purpose: 'root', credentialId: credential.id, model: 'm' })).rejects.toBeInstanceOf(ModelProfileInputError);
    await expect(setModelProfile(deps, tenant.id, { purpose: 'chat', credentialId: credential.id, model: 'a b' })).rejects.toBeInstanceOf(ModelProfileInputError);
    const other = await fx.store.tenants.ensure('user-b');
    await expect(setModelProfile(deps, other.id, { purpose: 'chat', credentialId: credential.id, model: 'm' })).rejects.toBeInstanceOf(UnknownCredentialError);
  });

  it('removing a key drops its profiles and is audited', async () => {
    const { credential } = await addCredential(deps, tenant.id, { kind: 'openai', apiKey: KEY });
    await setModelProfile(deps, tenant.id, { purpose: 'chat', credentialId: credential.id, model: 'gpt-5.1' });
    expect(await removeCredential(deps, tenant.id, credential.id)).toBe(true);
    expect(await removeCredential(deps, tenant.id, credential.id)).toBe(false);
    expect(await resolveModel(deps, tenant.id, 'chat')).toBeNull();
    expect((await fx.store.auditLog.recent(tenant.id, 1))[0]).toMatchObject({ action: 'credential.remove', targetId: credential.id });
  });
});
