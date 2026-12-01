// DeviceTokenVerifier over the sync server's internal introspection endpoint. The URL and
// the shared secret are operator configuration (the services share a private network).
import { z } from 'zod';
import type { SecretValue } from '../../domain/secret.ts';
import { DeviceAuthUnavailableError, type DeviceIdentity, type DeviceTokenVerifier } from '../../ports/deviceAuth.ts';

export type SyncIntrospectionOptions = {
  /** e.g. `http://focusnook-sync:8080` on the operator's network. */
  readonly baseUrl: string;
  readonly secret: SecretValue;
  readonly timeoutMs: number;
  /** Tests answer through this; production uses the global fetch. */
  readonly fetch?: typeof fetch;
};

const answerSchema = z.union([
  z.object({ active: z.literal(false) }),
  z.object({ active: z.literal(true), userId: z.uuid(), deviceId: z.string().min(1).max(200) }),
]);

export function createSyncIntrospection(options: SyncIntrospectionOptions): DeviceTokenVerifier {
  const endpoint = new URL('/internal/v1/devices/introspect', options.baseUrl);
  const send = options.fetch ?? fetch;
  return {
    async introspect(token, signal) {
      const timeout = AbortSignal.timeout(options.timeoutMs);
      let response: Response;
      try {
        response = await send(endpoint, {
          method: 'POST',
          headers: { authorization: `Bearer ${options.secret.reveal()}`, 'content-type': 'application/json' },
          // In the body, never the URL: proxies and access logs keep URLs.
          body: JSON.stringify({ token: token.reveal() }),
          redirect: 'error',
          signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
        });
      } catch {
        throw new DeviceAuthUnavailableError('unreachable');
      }
      // 404: the endpoint is disabled (no secret on the sync server); 401: secrets differ.
      if (response.status === 401 || response.status === 404) throw new DeviceAuthUnavailableError('rejected_secret');
      if (!response.ok) throw new DeviceAuthUnavailableError('unreachable');
      return parseAnswer(await response.json().catch(() => null));
    },
  };
}

function parseAnswer(body: unknown): DeviceIdentity | null {
  const parsed = answerSchema.safeParse(body);
  if (!parsed.success) throw new DeviceAuthUnavailableError('bad_response');
  return parsed.data.active ? { syncUserId: parsed.data.userId, deviceId: parsed.data.deviceId } : null;
}
