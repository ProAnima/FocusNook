// The introspection client: what it sends to the sync server and how it reads answers.
import { describe, expect, it } from 'vitest';
import { jsonReply, replaying, type Reply } from '../../../test/support/replay.ts';
import { SecretValue } from '../../domain/secret.ts';
import { DeviceAuthUnavailableError } from '../../ports/deviceAuth.ts';
import { createSyncIntrospection } from './introspection.ts';

const SECRET = 'internal-secret-for-tests-0123456789abcdef';
const TOKEN = 'fnk_device_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
const USER = '0193a7c2-5b1e-7c3d-9f00-1234567890ab';

function verifier(...replies: Reply[]) {
  const replay = replaying(...replies);
  const client = createSyncIntrospection({
    baseUrl: 'http://focusnook-sync:8080',
    secret: new SecretValue(SECRET),
    timeoutMs: 1000,
    fetch: replay.fetch,
  });
  return { replay, client };
}

async function unavailable(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (err) {
    if (err instanceof DeviceAuthUnavailableError) return err.reason;
    throw err;
  }
  throw new Error('expected DeviceAuthUnavailableError');
}

describe('sync introspection client', () => {
  it('posts the token in the body with the internal secret, never in the URL', async () => {
    const { replay, client } = verifier(jsonReply(200, { active: true, userId: USER, deviceId: 'laptop' }));
    expect(await client.introspect(new SecretValue(TOKEN))).toEqual({ syncUserId: USER, deviceId: 'laptop' });
    expect(replay.urls[0]).toBe('http://focusnook-sync:8080/internal/v1/devices/introspect');
    expect(replay.urls[0]).not.toContain(TOKEN);
    expect(replay.headers[0]?.get('authorization')).toBe(`Bearer ${SECRET}`);
    expect(replay.sent[0]).toEqual({ token: TOKEN });
  });

  it('an inactive token is null', async () => {
    const { client } = verifier(jsonReply(200, { active: false }));
    expect(await client.introspect(new SecretValue(TOKEN))).toBeNull();
  });

  it.each([
    [jsonReply(401, { error: 'unauthorized' }), 'rejected_secret'],
    [jsonReply(404, { error: 'not_found' }), 'rejected_secret'],
    [jsonReply(500, { error: 'database' }), 'unreachable'],
    [jsonReply(200, { active: true, userId: 'not-a-uuid', deviceId: 'x' }), 'bad_response'],
    [jsonReply(200, { active: true }), 'bad_response'],
    [{ status: 200, body: 'not json', contentType: 'text/plain' }, 'bad_response'],
  ] as const)('%o → unavailable (%s)', async (reply, reason) => {
    expect(await unavailable(verifier(reply).client.introspect(new SecretValue(TOKEN)))).toBe(reason);
  });

  it('a network failure is unreachable', async () => {
    const client = createSyncIntrospection({
      baseUrl: 'http://focusnook-sync:8080',
      secret: new SecretValue(SECRET),
      timeoutMs: 1000,
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    expect(await unavailable(client.introspect(new SecretValue(TOKEN)))).toBe('unreachable');
  });
});
