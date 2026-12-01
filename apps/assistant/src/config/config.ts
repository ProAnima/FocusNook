// Service configuration from the environment, validated at startup.
// Errors name the invalid keys only: values may be secrets and never reach logs.
import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const envSchema = z.object({
  ASSISTANT_HOST: z.string().min(1).default('127.0.0.1'),
  ASSISTANT_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ASSISTANT_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  ASSISTANT_READY_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
});

export type LogLevel = (typeof LOG_LEVELS)[number];

export type AssistantConfig = {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly readyTimeoutMs: number;
};

export class ConfigError extends Error {
  readonly invalidKeys: readonly string[];

  constructor(invalidKeys: readonly string[]) {
    super(`invalid configuration: ${invalidKeys.join(', ')}`);
    this.name = 'ConfigError';
    this.invalidKeys = invalidKeys;
  }
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): AssistantConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => String(issue.path[0] ?? '(root)'));
    throw new ConfigError([...new Set(keys)]);
  }
  const values = parsed.data;
  return {
    host: values.ASSISTANT_HOST,
    port: values.ASSISTANT_PORT,
    logLevel: values.ASSISTANT_LOG_LEVEL,
    readyTimeoutMs: values.ASSISTANT_READY_TIMEOUT_MS,
  };
}
