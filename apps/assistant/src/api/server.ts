import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { registerHealthRoutes, type HealthDeps } from './health.ts';

export type ServerDeps = HealthDeps & {
  readonly logger: FastifyBaseLogger;
};

// HTTP surface of the assistant. Fastify's request logging is replaced by one line per
// response with the route pattern (never the raw URL or headers) and the duration.
export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: deps.logger,
    logController: new LogController({ disableRequestLogging: true }),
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
  return app;
}
