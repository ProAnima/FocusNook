import { describe, expect, it } from 'vitest';
import { fullBucket, isIdle, takeToken, type Bucket } from './rateLimit.ts';

const POLICY = { capacity: 3, perMinute: 60 }; // one per second

describe('token bucket', () => {
  it('allows a burst up to the capacity, then says when the next request fits', () => {
    let bucket: Bucket = fullBucket(POLICY, 0);
    for (let i = 0; i < 3; i += 1) {
      const result = takeToken(POLICY, bucket, 0);
      expect(result.allowed).toBe(true);
      bucket = result.bucket;
    }
    const refused = takeToken(POLICY, bucket, 0);
    expect(refused).toMatchObject({ allowed: false, retryAfterMs: 1000 });
    expect(takeToken(POLICY, refused.bucket, 400).retryAfterMs).toBe(600);
    expect(takeToken(POLICY, refused.bucket, 1000).allowed).toBe(true);
  });

  it('refills up to the capacity only', () => {
    const empty = { tokens: 0, updatedAt: 0 };
    expect(isIdle(POLICY, empty, 2000)).toBe(false);
    expect(isIdle(POLICY, empty, 3000)).toBe(true);
    expect(takeToken(POLICY, empty, 3_600_000).bucket.tokens).toBe(2);
  });

  it('a clock going backwards does not mint tokens', () => {
    expect(takeToken(POLICY, { tokens: 0, updatedAt: 5000 }, 1000).allowed).toBe(false);
  });
});
