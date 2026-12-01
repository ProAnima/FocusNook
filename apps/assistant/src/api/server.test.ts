import { describe, expect, it } from 'vitest';
import { createLogger } from '../log/logger.ts';
import { buildServer } from './server.ts';

function serverWith(ready: boolean, failing: string[] = []) {
  return buildServer({
    logger: createLogger('silent'),
    readiness: () => Promise.resolve({ ready, failing }),
    access: { check: () => Promise.resolve({ kind: 'denied', reason: 'unauthenticated' }) },
    trustedProxies: [],
  });
}

describe('health routes', () => {
  it('answers /healthz', async () => {
    const response = await serverWith(true).inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('answers /readyz with 200 when every dependency is up', async () => {
    const response = await serverWith(true).inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready' });
  });

  it('answers /readyz with 503 and the failing checks', async () => {
    const response = await serverWith(false, ['postgres']).inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not_ready', failing: ['postgres'] });
  });
});
