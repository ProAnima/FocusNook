import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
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
  registerHealthRoutes(app, deps);
  registerDeviceRoutes(app, deps);
  return app;
}
