import { describe, expect, it } from 'vitest';
import type { ReadinessCheck } from '../ports/readiness.ts';
import { checkReadiness } from './readiness.ts';

const check = (name: string, run: ReadinessCheck['check']): ReadinessCheck => ({ name, check: run });

describe('checkReadiness', () => {
  it('is ready with no checks', async () => {
    expect(await checkReadiness([], 50)).toEqual({ ready: true, failing: [] });
  });

  it('reports failed, throwing and hanging checks by name', async () => {
    const report = await checkReadiness(
      [
        check('db', () => Promise.resolve(true)),
        check('queue', () => Promise.resolve(false)),
        check('vault', () => Promise.reject(new Error('down'))),
        check('slow', () => new Promise<boolean>(() => undefined)),
      ],
      30,
    );
    expect(report).toEqual({ ready: false, failing: ['queue', 'vault', 'slow'] });
  });
});
