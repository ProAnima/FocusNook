// End to end through HTTP: API → device access → introspection client → a sync server
// stand-in that answers like `POST /internal/v1/devices/introspect`.
import { describe, expect, it } from 'vitest';
import { createSyncIntrospection } from '../adapters/sync/introspection.ts';
import { createDeviceAccess } from '../app/deviceAccess.ts';
import { SecretValue } from '../domain/secret.ts';
import type { TenantId } from '../domain/tenant.ts';
import { createLogger } from '../log/logger.ts';
import { buildServer } from './server.ts';

const SECRET = 'internal-secret-for-tests-0123456789abcdef';
const TOKEN = 'fnk_device_live_token_0123456789';
const USER = '0193a7c2-5b1e-7c3d-9f00-1234567890ab';

function setup(options: { syncStatus?: number } = {}) {
  const sync = { live: new Set([TOKEN]), calls: 0 };
  const clock = { now: 0 };
  const lines: string[] = [];
  const syncFetch = (_url: unknown, init?: RequestInit): Promise<Response> => {
    sync.calls += 1;
    const auth = new Headers(init?.headers).get('authorization');
    const { token } = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { token?: string };
    if (auth !== `Bearer ${SECRET}`) return Promise.resolve(Response.json({ error: 'unauthorized' }, { status: 401 }));
    if (options.syncStatus) return Promise.resolve(Response.json({}, { status: options.syncStatus }));
    const answer = token !== undefined && sync.live.has(token) ? { active: true, userId: USER, deviceId: 'laptop' } : { active: false };
    return Promise.resolve(Response.json(answer));
  };
  const access = createDeviceAccess({
    verifier: createSyncIntrospection({ baseUrl: 'http://sync:8080', secret: new SecretValue(SECRET), timeoutMs: 500, fetch: syncFetch }),
    tenants: {
      ensure: (syncUserId) => Promise.resolve({ id: 'tenant-1' as TenantId, syncUserId, createdAt: new Date(0) }),
      findBySyncUserId: () => Promise.resolve(null),
    },
    now: () => clock.now,
    cacheTtlMs: 30_000,
    perClient: { capacity: 3, perMinute: 3 },
    perDevice: { capacity: 100, perMinute: 100 },
  });
  const server = buildServer({
    logger: createLogger('debug', { write: (chunk: string) => void lines.push(chunk) }),
    readiness: () => Promise.resolve({ ready: true, failing: [] }),
    access,
    trustedProxies: [],
  });
  const me = (token?: string) =>
    server.inject({ method: 'GET', url: '/v1/me', headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
  return { sync, clock, lines, server, me };
}

describe('device authentication over HTTP', () => {
  it('a live device token reaches /v1/me; health stays public', async () => {
    const { me, server } = setup();
    const response = await me(TOKEN);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ tenantId: 'tenant-1', deviceId: 'laptop' });
    expect((await server.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });

  it('no or a wrong token is 401 with a Bearer challenge', async () => {
    const { me } = setup();
    const missing = await me();
    expect(missing.statusCode).toBe(401);
    expect(missing.headers['www-authenticate']).toBe('Bearer');
    expect((await me('fnk_device_wrong')).json()).toEqual({ error: 'unauthenticated' });
  });

  it('a device revoked on the sync server is refused within the cache TTL', async () => {
    const { sync, clock, me } = setup();
    expect((await me(TOKEN)).statusCode).toBe(200);
    sync.live.delete(TOKEN);
    clock.now = 30_000;
    expect((await me(TOKEN)).statusCode).toBe(401);
  });

  it('too many bad tokens from one client: 429 with Retry-After', async () => {
    const { me } = setup();
    for (let i = 0; i < 3; i += 1) await me(`bad-${i}`);
    const limited = await me('bad-3');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('20');
  });

  it('the sync server down or misconfigured is 503, not 401', async () => {
    expect((await setup({ syncStatus: 500 }).me(TOKEN)).statusCode).toBe(503);
    expect((await setup({ syncStatus: 404 }).me(TOKEN)).json()).toEqual({ error: 'auth_unavailable' });
  });

  it('neither the device token nor the internal secret reaches the log', async () => {
    const { me, lines } = setup();
    await me(TOKEN);
    await me('fnk_device_wrong_but_secret');
    const output = lines.join('');
    expect(output).toContain('access denied');
    expect(output).not.toContain(TOKEN);
    expect(output).not.toContain('fnk_device_wrong_but_secret');
    expect(output).not.toContain(SECRET);
  });
});
