import Fastify, { LogController, type FastifyBaseLogger, type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { ApiError, ApiErrorCode } from '../contracts/assistantApi.ts';
import { registerDeviceRoutes, type DeviceRoutesDeps } from './deviceAuth.ts';
import { registerHealthRoutes, type HealthDeps } from './health.ts';

export type ServerDeps = HealthDeps &
  DeviceRoutesDeps & {
    readonly logger: FastifyBaseLogger;
    /** Reverse proxies whose X-Forwarded-For is believed (client address for rate limits). */
    readonly trustedProxies: readonly string[];
  };

// HTTP surface of the assistant. Fastify's request logging is replaced by one line per
// response with the route pattern (never the raw URL or headers) and the duration.
export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: deps.logger,
    logController: new LogController({ disableRequestLogging: true }),
    ...(deps.trustedProxies.length === 0 ? {} : { trustProxy: [...deps.trustedProxies] }),
  });
  app.addHook('onResponse', async (request, reply) => {
    request.log.debug(
      {
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      'request',
    );
  });
  app.setErrorHandler(answerError);
  registerHealthRoutes(app, deps);
  registerDeviceRoutes(app, deps);
  return app;
}

const CLIENT_ERRORS: Readonly<Record<number, ApiErrorCode>> = { 401: 'unauthenticated', 404: 'not_found', 429: 'rate_limited' };

/**
 * Whatever a handler throws becomes an `ApiError` code: the client never gets an error's
 * text (a database message can quote the data). Fastify's own refusals (a body that is
 * not JSON, too large) keep their 4xx status; everything else is `internal` and is logged
 * by type and code only (see the logger's serializers).
 */
function answerError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): FastifyReply | undefined {
  const status = error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
  if (status === 500) request.log.error({ err: error, route: request.routeOptions.url ?? 'unmatched' }, 'request failed');
  if (reply.sent) return;
  const code: ApiErrorCode = status === 500 ? 'internal' : (CLIENT_ERRORS[status] ?? 'invalid_request');
  return reply.code(status).send({ error: code } satisfies ApiError);
}
