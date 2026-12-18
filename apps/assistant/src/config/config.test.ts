import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

const KEY_A = Buffer.alloc(32, 1).toString('base64');
const KEY_B = Buffer.alloc(32, 2).toString('base64');

const REQUIRED = {
  ASSISTANT_DATABASE_URL: 'postgres://assistant:pw@127.0.0.1:5432/assistant',
  ASSISTANT_MASTER_KEYS: `k1:${KEY_A}`,
  ASSISTANT_MASTER_KEY_ID: 'k1',
  ASSISTANT_SYNC_INTERNAL_URL: 'http://focusnook-sync:8080',
  ASSISTANT_SYNC_INTERNAL_SECRET: 'internal-secret-for-tests-0123456789abcdef',
};

function invalidKeys(env: Record<string, string>): readonly string[] {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.invalidKeys;
    throw err;
  }
  return [];
}

describe('loadConfig', () => {
  it('applies defaults that bind to loopback', () => {
    const config = loadConfig(REQUIRED);
    expect(config).toMatchObject({ host: '127.0.0.1', port: 8787, logLevel: 'info', readyTimeoutMs: 2000 });
    expect(config.databaseUrl).toBe(REQUIRED.ASSISTANT_DATABASE_URL);
    expect(config.masterKeyId).toBe('k1');
    expect(Buffer.from(config.masterKeys.get('k1') ?? []).equals(Buffer.alloc(32, 1))).toBe(true);
  });

  it('reads values from the environment', () => {
    const config = loadConfig({ ...REQUIRED, ASSISTANT_PORT: '9000', ASSISTANT_LOG_LEVEL: 'debug' });
    expect(config.port).toBe(9000);
    expect(config.logLevel).toBe('debug');
  });

  it('requires the database and the master keys', () => {
    expect(invalidKeys({})).toEqual([
      'ASSISTANT_DATABASE_URL',
      'ASSISTANT_MASTER_KEYS',
      'ASSISTANT_MASTER_KEY_ID',
      'ASSISTANT_SYNC_INTERNAL_URL',
      'ASSISTANT_SYNC_INTERNAL_SECRET',
    ]);
  });

  it('device auth: defaults, a TTL of at most a minute, a long secret, http(s) only', () => {
    const config = loadConfig(REQUIRED);
    expect(config).toMatchObject({ authCacheTtlMs: 30_000, rateLimitPerMinute: 120, authChecksPerMinute: 30, trustedProxies: [] });
    expect(loadConfig({ ...REQUIRED, ASSISTANT_TRUSTED_PROXIES: '127.0.0.1, 10.0.0.0/8' }).trustedProxies).toEqual(['127.0.0.1', '10.0.0.0/8']);
    expect(loadConfig(REQUIRED).dailyTokenQuota).toBe(2_000_000);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_DAILY_TOKEN_QUOTA: '0' })).toEqual(['ASSISTANT_DAILY_TOKEN_QUOTA']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_AUTH_CACHE_TTL_MS: '60001' })).toEqual(['ASSISTANT_AUTH_CACHE_TTL_MS']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_SYNC_INTERNAL_SECRET: 'short' })).toEqual(['ASSISTANT_SYNC_INTERNAL_SECRET']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_SYNC_INTERNAL_URL: 'file:///etc/passwd' })).toEqual(['ASSISTANT_SYNC_INTERNAL_URL']);
  });

  it('loads several master keys during rotation', () => {
    const config = loadConfig({ ...REQUIRED, ASSISTANT_MASTER_KEYS: `k1:${KEY_A}, k2:${KEY_B}`, ASSISTANT_MASTER_KEY_ID: 'k2' });
    expect([...config.masterKeys.keys()]).toEqual(['k1', 'k2']);
  });

  it('rejects malformed master keys and an active id that is not loaded', () => {
    const short = Buffer.alloc(16).toString('base64');
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_MASTER_KEYS: `k1:${short}` })).toEqual(['ASSISTANT_MASTER_KEYS']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_MASTER_KEYS: `k1:${KEY_A},k1:${KEY_B}` })).toEqual(['ASSISTANT_MASTER_KEYS']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_MASTER_KEYS: KEY_A })).toEqual(['ASSISTANT_MASTER_KEYS']);
    expect(invalidKeys({ ...REQUIRED, ASSISTANT_MASTER_KEY_ID: 'k9' })).toEqual(['ASSISTANT_MASTER_KEY_ID']);
  });

  it('names invalid keys without echoing their values', () => {
    const env = { ...REQUIRED, ASSISTANT_PORT: 'secret-value-70000', ASSISTANT_LOG_LEVEL: 'loud' };
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(invalidKeys(env)).toEqual(['ASSISTANT_PORT', 'ASSISTANT_LOG_LEVEL']);
    try {
      loadConfig({ ...env, ASSISTANT_DATABASE_URL: 'mysql://user:hunter2@db' });
    } catch (err) {
      expect((err as Error).message).not.toContain('secret-value');
      expect((err as Error).message).not.toContain('hunter2');
    }
  });
});
