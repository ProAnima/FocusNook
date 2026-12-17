// Authenticated part of the HTTP API (AS-F4): every route registered through
// registerDeviceRoutes requires a FocusNook device token (`Authorization: Bearer …`).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AccessDecision, DeviceAccess, DeviceSession } from '../app/deviceAccess.ts';
import type { ApiError, Me } from '../contracts/assistantApi.ts';

declare module 'fastify' {
  interface FastifyRequest {
    deviceSession: DeviceSession | null;
  }
}

export type DeviceRoutesDeps = {
  readonly access: DeviceAccess;
  /** More routes behind the same check (the assistant API, AS-C5). */
  readonly deviceRoutes?: readonly ((scope: FastifyInstance) => void)[];
};

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim();
}

function refuse(reply: FastifyReply, decision: Exclude<AccessDecision, { kind: 'granted' }>): FastifyReply {
  if (decision.reason === 'rate_limited') {
    return reply
      .code(429)
      .header('retry-after', String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))))
      .send({ error: 'rate_limited' } satisfies ApiError);
  }
  if (decision.reason === 'unavailable') return reply.code(503).send({ error: 'auth_unavailable' } satisfies ApiError);
  return reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'unauthenticated' } satisfies ApiError);
}

export function registerDeviceRoutes(app: FastifyInstance, deps: DeviceRoutesDeps): void {
  app.decorateRequest('deviceSession', null);
  void app.register((scope, _options, done) => {
    scope.addHook('onRequest', async (request, reply) => {
      const decision = await deps.access.check(bearerToken(request), request.ip);
      if (decision.kind !== 'granted') {
        request.log.info({ route: request.routeOptions.url ?? 'unmatched', reason: decision.reason }, 'access denied');
        return refuse(reply, decision);
      }
      request.deviceSession = decision.session;
      return undefined;
    });

    /** Who the API sees: lets a client check its access to the assistant. */
    scope.get('/v1/me', (request, reply) => {
      const session = request.deviceSession;
      if (session === null) return reply.code(401).send({ error: 'unauthenticated' } satisfies ApiError);
      return { tenantId: session.tenantId, deviceId: session.deviceId } satisfies Me;
    });
    for (const register of deps.deviceRoutes ?? []) register(scope);
    done();
  });
}
