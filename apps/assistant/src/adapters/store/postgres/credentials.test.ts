// Provider credentials and model profiles: sealed keys, tenant isolation (A/B), and a
// profile that can only point at its own tenant's key.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStoreFixture, type StoreFixture } from '../../../../test/support/store.ts';
import { SecretValue, secretHint } from '../../../domain/credentials.ts';
import { UnknownCredentialError, type CredentialSummary } from '../../../ports/credentials.ts';
import type { Tenant } from '../../../ports/tenants.ts';
import { withTenant } from './database.ts';

const KEY_A = 'sk-ant-api03-tenant-a-0123456789abcdef';
const KEY_B = 'sk-or-v1-tenant-b-fedcba9876543210';

describe('provider credentials', () => {
  let fx: StoreFixture;
  let a: Tenant;
  let b: Tenant;
  let credA: CredentialSummary;
  let credB: CredentialSummary;

  beforeEach(async () => {
    fx = await createStoreFixture();
    a = await fx.store.tenants.ensure('user-a');
    b = await fx.store.tenants.ensure('user-b');
    const keyA = new SecretValue(KEY_A);
    credA = await fx.store.credentials.add(a.id, { kind: 'anthropic', apiKey: keyA, baseUrl: null, hint: secretHint(keyA) });
    const keyB = new SecretValue(KEY_B);
    credB = await fx.store.credentials.add(b.id, {
      kind: 'openai_compatible', apiKey: keyB, baseUrl: 'https://openrouter.ai/api/v1', hint: secretHint(keyB),
    });
  });

  afterEach(() => fx.db.close());

  it('lists summaries without the key and opens the key for its own tenant only', async () => {
    expect(await fx.store.credentials.list(a.id)).toEqual([credA]);
    expect(credA).toMatchObject({ kind: 'anthropic', baseUrl: null, hint: '…cdef', status: 'valid' });
    expect(JSON.stringify(credA)).not.toContain(KEY_A);
    const access = await fx.store.credentials.access(a.id, credA.id);
    expect(access?.apiKey.reveal()).toBe(KEY_A);
    expect(await fx.store.credentials.access(a.id, credB.id)).toBeNull();
    expect(await fx.store.credentials.access(a.id, 'not-a-uuid')).toBeNull();
  });

  it('the key is not stored in the clear', async () => {
    const rows = await fx.db.transaction((client) =>
      client.query<{ dump: string }>("SELECT encode(secret, 'escape') || coalesce(base_url, '') || secret_hint AS dump FROM provider_credentials"),
    );
    const dump = rows.map((r) => r.dump).join('\n');
    expect(dump).not.toContain(KEY_A);
    expect(dump).not.toContain(KEY_B);
    expect(dump).not.toContain('0123456789');
  });

  it('a tenant cannot mark, remove or point a profile at another tenant’s key', async () => {
    await fx.store.credentials.markInvalid(a.id, credB.id);
    expect(await fx.store.credentials.remove(a.id, credB.id)).toBe(false);
    expect((await fx.store.credentials.list(b.id))[0]?.status).toBe('valid');
    await expect(fx.store.modelProfiles.set(a.id, 'chat', credB.id, 'm')).rejects.toBeInstanceOf(UnknownCredentialError);
    await expect(fx.store.modelProfiles.set(a.id, 'chat', 'nope', 'm')).rejects.toBeInstanceOf(UnknownCredentialError);
  });

  it('the schema itself refuses a profile on another tenant’s key', async () => {
    const write = withTenant(fx.db, a.id, (client) =>
      client.query("INSERT INTO model_profiles (tenant_id, purpose, credential_id, model) VALUES ($1, 'chat', $2, 'm')", [
        a.id,
        credB.id,
      ]),
    );
    await expect(write).rejects.toThrow();
  });

  it('profiles upsert per purpose and go away with their key', async () => {
    await fx.store.modelProfiles.set(a.id, 'chat', credA.id, 'claude-opus-5-5');
    const voice = await fx.store.modelProfiles.set(a.id, 'voice', credA.id, 'claude-haiku-5-5');
    await fx.store.modelProfiles.set(a.id, 'voice', credA.id, 'claude-sonnet-5-5');
    const profiles = await fx.store.modelProfiles.list(a.id);
    expect(profiles.map((p) => [p.purpose, p.model])).toEqual([['chat', 'claude-opus-5-5'], ['voice', 'claude-sonnet-5-5']]);
    expect(voice.credentialId).toBe(credA.id);
    expect(await fx.store.modelProfiles.list(b.id)).toEqual([]);
    expect(await fx.store.credentials.remove(a.id, credA.id)).toBe(true);
    expect(await fx.store.modelProfiles.list(a.id)).toEqual([]);
  });

  it('marks a key invalid', async () => {
    await fx.store.credentials.markInvalid(a.id, credA.id);
    expect((await fx.store.credentials.list(a.id))[0]?.status).toBe('invalid');
  });
});
