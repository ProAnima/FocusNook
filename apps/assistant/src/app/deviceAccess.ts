// Who is calling the assistant API (AS-F4). A client presents its FocusNook device token;
// the sync server confirms it (DeviceTokenVerifier) and the answer is cached for at most a
// minute, so a revoked or signed-out device loses access within the cache TTL. The token
// is kept only as a SHA-256 digest (cache key) and never stored or logged.
import { createHash } from 'node:crypto';
import { fullBucket, isIdle, takeToken, type Bucket, type BucketPolicy } from '../domain/rateLimit.ts';
import { SecretValue } from '../domain/secret.ts';
import type { TenantId } from '../domain/tenant.ts';
import { DeviceAuthUnavailableError, type DeviceTokenVerifier } from '../ports/deviceAuth.ts';
import type { TenantDirectory } from '../ports/tenants.ts';

export type DeviceSession = {
  readonly tenantId: TenantId;
  readonly syncUserId: string;
  readonly deviceId: string;
};

export type AccessDecision =
  | { readonly kind: 'granted'; readonly session: DeviceSession }
  | { readonly kind: 'denied'; readonly reason: 'unauthenticated' | 'unavailable' }
  | { readonly kind: 'denied'; readonly reason: 'rate_limited'; readonly retryAfterMs: number };

/** Hard ceiling of the cache TTL: the revocation promise of AS-F4 is "within a minute". */
export const MAX_AUTH_CACHE_TTL_MS = 60_000;

export type DeviceAccessOptions = {
  readonly verifier: DeviceTokenVerifier;
  readonly tenants: TenantDirectory;
  /** Milliseconds; injected for tests. */
  readonly now: () => number;
  readonly cacheTtlMs: number;
  /** Token checks that are not answered from the cache, per client address. */
  readonly perClient: BucketPolicy;
  /** Authenticated requests, per device. */
  readonly perDevice: BucketPolicy;
  readonly maxEntries?: number;
};

export type DeviceAccess = {
  /** `token` is the bearer token as sent (null when absent); `clientKey` is the client address. */
  check(token: string | null, clientKey: string): Promise<AccessDecision>;
};

/** Buckets by key, dropping idle ones when the map grows (memory stays bounded). */
export class RateLimiter {
  readonly #policy: BucketPolicy;
  readonly #maxEntries: number;
  readonly #buckets = new Map<string, Bucket>();

  constructor(policy: BucketPolicy, maxEntries: number) {
    this.#policy = policy;
    this.#maxEntries = maxEntries;
  }

  take(key: string, now: number): number {
    const result = takeToken(this.#policy, this.#buckets.get(key) ?? fullBucket(this.#policy, now), now);
    this.#buckets.delete(key);
    this.#buckets.set(key, result.bucket);
    if (this.#buckets.size > this.#maxEntries) this.#prune(now);
    return result.allowed ? 0 : result.retryAfterMs;
  }

  #prune(now: number): void {
    for (const [key, bucket] of this.#buckets) {
      if (isIdle(this.#policy, bucket, now)) this.#buckets.delete(key);
    }
    // Still full of active clients: forget the least recently used.
    for (const key of this.#buckets.keys()) {
      if (this.#buckets.size <= this.#maxEntries) break;
      this.#buckets.delete(key);
    }
  }
}

function limitDevice(devices: RateLimiter, session: DeviceSession, now: number): AccessDecision {
  const retryAfterMs = devices.take(`${session.syncUserId}/${session.deviceId}`, now);
  return retryAfterMs > 0 ? { kind: 'denied', reason: 'rate_limited', retryAfterMs } : { kind: 'granted', session };
}

type CachedSession = { readonly session: DeviceSession; readonly expiresAt: number };

const MAX_TOKEN_CHARS = 512;

export function createDeviceAccess(options: DeviceAccessOptions): DeviceAccess {
  const ttl = Math.min(options.cacheTtlMs, MAX_AUTH_CACHE_TTL_MS);
  const maxEntries = options.maxEntries ?? 10_000;
  const cache = new Map<string, CachedSession>();
  const clients = new RateLimiter(options.perClient, maxEntries);
  const devices = new RateLimiter(options.perDevice, maxEntries);

  const deviceLimit = (session: DeviceSession, now: number): AccessDecision => limitDevice(devices, session, now);

  const verify = async (token: SecretValue, digest: string, now: number): Promise<AccessDecision> => {
    let identity;
    try {
      identity = await options.verifier.introspect(token);
    } catch (err) {
      // Fail closed: without the sync server's answer a device is not let in.
      if (err instanceof DeviceAuthUnavailableError) return { kind: 'denied', reason: 'unavailable' };
      throw err;
    }
    if (!identity) return { kind: 'denied', reason: 'unauthenticated' };
    const tenant = await options.tenants.ensure(identity.syncUserId);
    const session: DeviceSession = { tenantId: tenant.id, syncUserId: identity.syncUserId, deviceId: identity.deviceId };
    cache.set(digest, { session, expiresAt: now + ttl });
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value ?? digest);
    return deviceLimit(session, now);
  };

  return {
    async check(token, clientKey) {
      const now = options.now();
      const digest = token === null ? null : createHash('sha256').update(token).digest('hex');
      const cached = digest === null ? undefined : cache.get(digest);
      if (cached && cached.expiresAt > now) return deviceLimit(cached.session, now);
      if (digest !== null) cache.delete(digest);
      // Every check that reaches the sync server costs the client a token: brute force
      // and floods of bad tokens stop here, not at the sync server.
      const retryAfterMs = clients.take(clientKey, now);
      if (retryAfterMs > 0) return { kind: 'denied', reason: 'rate_limited', retryAfterMs };
      if (token === null || digest === null || token.length === 0 || token.length > MAX_TOKEN_CHARS) {
        return { kind: 'denied', reason: 'unauthenticated' };
      }
      return verify(new SecretValue(token), digest, now);
    },
  };
}
