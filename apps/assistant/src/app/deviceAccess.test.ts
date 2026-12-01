// AS-F4 acceptance on the application side: a revoked device loses access within the
// cache TTL (never more than a minute), the sync server being down refuses access, and
// rate limits stop floods of bad tokens before they reach the sync server.
import { describe, expect, it } from 'vitest';
import type { SecretValue } from '../domain/secret.ts';
import type { TenantId } from '../domain/tenant.ts';
import { DeviceAuthUnavailableError, type DeviceIdentity, type DeviceTokenVerifier } from '../ports/deviceAuth.ts';
import type { Tenant, TenantDirectory } from '../ports/tenants.ts';
import { createDeviceAccess, MAX_AUTH_CACHE_TTL_MS, type DeviceAccessOptions } from './deviceAccess.ts';

const TOKEN = 'fnk_device_live_token_0123456789';
const USER = '0193a7c2-5b1e-7c3d-9f00-1234567890ab';

/** The sync server's view: a mutable set of live tokens. */
class FakeSync implements DeviceTokenVerifier {
  readonly live = new Map<string, DeviceIdentity>([[TOKEN, { syncUserId: USER, deviceId: 'laptop' }]]);
  readonly seen: SecretValue[] = [];
  down = false;

  introspect(token: SecretValue): Promise<DeviceIdentity | null> {
    this.seen.push(token);
    if (this.down) return Promise.reject(new DeviceAuthUnavailableError('unreachable'));
    return Promise.resolve(this.live.get(token.reveal()) ?? null);
  }
}

class FakeTenants implements TenantDirectory {
  ensured = 0;

  ensure(syncUserId: string): Promise<Tenant> {
    this.ensured += 1;
    return Promise.resolve({ id: `tenant-of-${syncUserId}` as TenantId, syncUserId, createdAt: new Date(0) });
  }

  findBySyncUserId(): Promise<Tenant | null> {
    return Promise.resolve(null);
  }
}

function setup(overrides: Partial<DeviceAccessOptions> = {}) {
  const sync = new FakeSync();
  const tenants = new FakeTenants();
  const clock = { now: 0 };
  const access = createDeviceAccess({
    verifier: sync,
    tenants,
    now: () => clock.now,
    cacheTtlMs: 30_000,
    perClient: { capacity: 5, perMinute: 5 },
    perDevice: { capacity: 100, perMinute: 100 },
    ...overrides,
  });
  return { sync, tenants, clock, access };
}

describe('device access', () => {
  it('grants a live device its tenant and caches the answer', async () => {
    const { sync, tenants, access } = setup();
    const first = await access.check(TOKEN, '203.0.113.1');
    expect(first).toEqual({ kind: 'granted', session: { tenantId: `tenant-of-${USER}`, syncUserId: USER, deviceId: 'laptop' } });
    await access.check(TOKEN, '203.0.113.1');
    expect(sync.seen).toHaveLength(1);
    expect(tenants.ensured).toBe(1);
    expect(JSON.stringify(sync.seen)).not.toContain(TOKEN);
  });

  it('a revoked device loses access once the cache entry expires (≤ 1 minute)', async () => {
    const { sync, clock, access } = setup();
    expect((await access.check(TOKEN, 'c')).kind).toBe('granted');
    sync.live.clear(); // revoked, signed out elsewhere or account deleted
    clock.now = 29_999;
    expect((await access.check(TOKEN, 'c')).kind).toBe('granted');
    clock.now = 30_000;
    expect(await access.check(TOKEN, 'c')).toEqual({ kind: 'denied', reason: 'unauthenticated' });
  });

  it('the TTL is capped at a minute whatever is configured', async () => {
    const { sync, clock, access } = setup({ cacheTtlMs: 10 * 60_000 });
    await access.check(TOKEN, 'c');
    sync.live.clear();
    clock.now = MAX_AUTH_CACHE_TTL_MS;
    expect((await access.check(TOKEN, 'c')).kind).toBe('denied');
  });

  it('fails closed when the sync server cannot answer, even for a device seen before', async () => {
    const { sync, clock, access } = setup();
    await access.check(TOKEN, 'c');
    sync.down = true;
    clock.now = 30_000;
    expect(await access.check(TOKEN, 'c')).toEqual({ kind: 'denied', reason: 'unavailable' });
  });

  it('missing and unknown tokens are unauthenticated; a flood of them is rate limited per client', async () => {
    const { sync, access } = setup();
    expect(await access.check(null, 'attacker')).toEqual({ kind: 'denied', reason: 'unauthenticated' });
    for (let i = 0; i < 4; i += 1) expect((await access.check(`guess-${i}`, 'attacker')).kind).toBe('denied');
    expect(await access.check('guess-5', 'attacker')).toMatchObject({ reason: 'rate_limited', retryAfterMs: 12_000 });
    expect(sync.seen).toHaveLength(4);
    // Another client is not affected, and a cached device is not charged per request.
    expect((await access.check(TOKEN, 'someone-else')).kind).toBe('granted');
  });

  it('limits requests per device', async () => {
    const { access } = setup({ perDevice: { capacity: 2, perMinute: 2 } });
    expect((await access.check(TOKEN, 'a')).kind).toBe('granted');
    expect((await access.check(TOKEN, 'b')).kind).toBe('granted');
    expect(await access.check(TOKEN, 'c')).toMatchObject({ kind: 'denied', reason: 'rate_limited' });
  });

  it('an absurdly long token never reaches the sync server', async () => {
    const { sync, access } = setup();
    expect((await access.check('x'.repeat(5000), 'c')).kind).toBe('denied');
    expect(sync.seen).toHaveLength(0);
  });
});
