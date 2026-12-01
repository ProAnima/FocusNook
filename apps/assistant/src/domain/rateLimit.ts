// Token bucket: `capacity` requests at once, refilled at `perMinute` per minute.
// Pure: the caller keeps the buckets and passes the time.

export type BucketPolicy = { readonly capacity: number; readonly perMinute: number };
export type Bucket = { readonly tokens: number; readonly updatedAt: number };

export type TakeResult = {
  readonly allowed: boolean;
  readonly bucket: Bucket;
  /** When not allowed: how long until one request fits. */
  readonly retryAfterMs: number;
};

const MINUTE_MS = 60_000;

export function fullBucket(policy: BucketPolicy, now: number): Bucket {
  return { tokens: policy.capacity, updatedAt: now };
}

export function takeToken(policy: BucketPolicy, bucket: Bucket, now: number): TakeResult {
  const elapsed = Math.max(0, now - bucket.updatedAt);
  const tokens = Math.min(policy.capacity, bucket.tokens + (elapsed * policy.perMinute) / MINUTE_MS);
  if (tokens >= 1) return { allowed: true, bucket: { tokens: tokens - 1, updatedAt: now }, retryAfterMs: 0 };
  const retryAfterMs = Math.ceil(((1 - tokens) * MINUTE_MS) / policy.perMinute);
  return { allowed: false, bucket: { tokens, updatedAt: now }, retryAfterMs };
}

/** A bucket that has refilled completely carries no state worth keeping. */
export function isIdle(policy: BucketPolicy, bucket: Bucket, now: number): boolean {
  return bucket.tokens + ((now - bucket.updatedAt) * policy.perMinute) / MINUTE_MS >= policy.capacity;
}
