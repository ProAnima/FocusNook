import type { FastifyInstance } from 'fastify';
import type { ReadinessReport } from '../app/readiness.ts';

export type HealthDeps = {
  readonly readiness: () => Promise<ReadinessReport>;
};

// /healthz — the process is alive; /readyz — every dependency is reachable.
export function registerHealthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get('/healthz', () => ({ status: 'ok' }));
  app.get('/readyz', async (request, reply) => {
    const report = await deps.readiness();
    if (report.ready) return { status: 'ready' };
    request.log.warn({ failing: report.failing }, 'not ready');
    return reply.code(503).send({ status: 'not_ready', failing: report.failing });
  });
}
