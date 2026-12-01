// Acceptance of AS-F1: a forbidden import fails lint. Lints probe sources against the
// exact boundary rules from eslint.boundaries.js (no type information needed).
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { boundaries } from '../../eslint.boundaries.js';

const appRoot = fileURLToPath(new URL('../../', import.meta.url));

const eslint = new ESLint({
  cwd: appRoot,
  overrideConfigFile: true,
  overrideConfig: [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } }, ...boundaries],
});

async function boundaryErrors(filePath: string, source: string): Promise<number> {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports').length;
}

describe('layer boundaries', () => {
  it.each([
    ['src/domain/probe.ts', "import { a } from '../adapters/llm/anthropic.ts';"],
    ['src/domain/probe.ts', "import { z } from 'zod';"],
    ['src/domain/probe.ts', "import { readFile } from 'node:fs/promises';"],
    ['src/ports/probe.ts', "import { run } from '../app/turn.ts';"],
    ['src/app/probe.ts', "import { repo } from '../adapters/store/postgres/tenants.ts';"],
    ['src/app/probe.ts', "import Anthropic from '@anthropic-ai/sdk';"],
    ['src/app/probe.ts', "import { pino } from 'pino';"],
    ['src/api/probe.ts', "import { repo } from '../adapters/store/postgres/tenants.ts';"],
    ['src/api/probe.ts', "import { rule } from '../domain/policy.ts';"],
    ['src/workers/probe.ts', "import { route } from '../api/server.ts';"],
    ['src/adapters/store/probe.ts', "import OpenAI from 'openai';"],
    ['src/adapters/llm/probe.ts', "import { run } from '../../app/turn.ts';"],
    ['src/app/probe.ts', "import pg from 'pg';"],
    ['src/adapters/store/postgres/probe.ts', "import { PGlite } from '@electric-sql/pglite';"],
    ['src/adapters/llm/probe.ts', "import { Agent } from 'undici';"],
    ['src/domain/probe.ts', "import type { Me } from '../contracts/assistantApi.ts';"],
    ['src/contracts/probe.ts', "import type { TenantId } from '../domain/tenant.ts';"],
    ['src/app/probe.ts', "import { fetch } from 'undici';"],
  ])('%s rejects %s', async (filePath, source) => {
    expect(await boundaryErrors(filePath, source)).toBeGreaterThan(0);
  });

  it.each([
    ['src/domain/probe.ts', "import { summarizeReadiness } from './health.ts';"],
    ['src/app/probe.ts', "import { summarizeReadiness } from '../domain/health.ts';"],
    ['src/app/probe.ts', "import type { ReadinessCheck } from '../ports/readiness.ts';"],
    ['src/adapters/llm/probe.ts', "import Anthropic from '@anthropic-ai/sdk';"],
    ['src/adapters/llm/probe.ts', "import type { ReadinessCheck } from '../../ports/readiness.ts';"],
    ['src/adapters/store/probe.ts', "import pg from 'pg';"],
    ['src/adapters/net/probe.ts', "import { Agent } from 'undici';"],
    ['src/api/probe.ts', "import type { Me } from '../contracts/assistantApi.ts';"],
    ['src/app/probe.ts', "import type { PlanItem } from '../contracts/plannerTools.ts';"],
    ['src/adapters/llm/probe.ts', "import OpenAI from 'openai';"],
    ['src/adapters/llm/probe.ts', "import { createGuardedFetch } from '../net/guardedFetch.ts';"],
    ['src/api/probe.ts', "import Fastify from 'fastify';"],
    ['src/api/probe.ts', "import { checkReadiness } from '../app/readiness.ts';"],
    ['src/main.ts', "import { repo } from './adapters/store/postgres/tenants.ts';"],
  ])('%s allows %s', async (filePath, source) => {
    expect(await boundaryErrors(filePath, source)).toBe(0);
  });
});
