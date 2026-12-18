// Service configuration from the environment, validated at startup.
// Errors name the invalid keys only: values may be secrets and never reach logs.
import { z } from 'zod';

const MASTER_KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const MASTER_KEY_BYTES = 32;

/** Malformed entries make the whole value invalid (an empty map), never a partial keyring. */
function parseMasterKeys(value: string): Map<string, Uint8Array> {
  const keys = new Map<string, Uint8Array>();
  for (const entry of value.split(',')) {
    const [id, encoded, ...extra] = entry.trim().split(':');
    const key = Buffer.from(encoded ?? '', 'base64');
    if (!id || !MASTER_KEY_ID.test(id) || extra.length > 0 || key.length !== MASTER_KEY_BYTES || keys.has(id)) {
      return new Map();
    }
    keys.set(id, key);
  }
  return keys;
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const envSchema = z.object({
  ASSISTANT_HOST: z.string().min(1).default('127.0.0.1'),
  ASSISTANT_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ASSISTANT_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  ASSISTANT_READY_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  ASSISTANT_DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\/.+/),
  // `id:base64,id:base64` — 32-byte keys; several only while rotating (docs/assistant-architecture.md).
  ASSISTANT_MASTER_KEYS: z.string().transform(parseMasterKeys).refine((keys) => keys.size > 0),
  ASSISTANT_MASTER_KEY_ID: z.string().regex(MASTER_KEY_ID),
  // The sync server's internal introspection (AS-F4): operator network, shared secret.
  ASSISTANT_SYNC_INTERNAL_URL: z.url({ protocol: /^https?$/ }),
  ASSISTANT_SYNC_INTERNAL_SECRET: z.string().min(32),
  // A revoked device loses access within this TTL; never more than a minute.
  ASSISTANT_AUTH_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(60_000).default(30_000),
  ASSISTANT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(120),
  ASSISTANT_AUTH_CHECKS_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(30),
  // Model tokens one account may spend per UTC day (all counters), AS-C5.
  ASSISTANT_DAILY_TOKEN_QUOTA: z.coerce.number().int().min(1).default(2_000_000),
  // Comma-separated addresses/CIDRs of reverse proxies whose X-Forwarded-For is trusted.
  ASSISTANT_TRUSTED_PROXIES: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((entry) => entry.trim()).filter((entry) => entry !== '')),
  // Zod runs this even when a field above failed: report the id only if the keys parsed.
}).refine((env) => env.ASSISTANT_MASTER_KEYS.size === 0 || env.ASSISTANT_MASTER_KEYS.has(env.ASSISTANT_MASTER_KEY_ID), {
  path: ['ASSISTANT_MASTER_KEY_ID'],
});

export type LogLevel = (typeof LOG_LEVELS)[number];

export type AssistantConfig = {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly readyTimeoutMs: number;
  readonly databaseUrl: string;
  readonly masterKeys: ReadonlyMap<string, Uint8Array>;
  readonly masterKeyId: string;
  readonly syncInternalUrl: string;
  readonly syncInternalSecret: string;
  readonly authCacheTtlMs: number;
  readonly rateLimitPerMinute: number;
  readonly authChecksPerMinute: number;
  readonly trustedProxies: readonly string[];
  readonly dailyTokenQuota: number;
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
    databaseUrl: values.ASSISTANT_DATABASE_URL,
    masterKeys: values.ASSISTANT_MASTER_KEYS,
    masterKeyId: values.ASSISTANT_MASTER_KEY_ID,
    syncInternalUrl: values.ASSISTANT_SYNC_INTERNAL_URL,
    syncInternalSecret: values.ASSISTANT_SYNC_INTERNAL_SECRET,
    authCacheTtlMs: values.ASSISTANT_AUTH_CACHE_TTL_MS,
    rateLimitPerMinute: values.ASSISTANT_RATE_LIMIT_PER_MINUTE,
    authChecksPerMinute: values.ASSISTANT_AUTH_CHECKS_PER_MINUTE,
    trustedProxies: values.ASSISTANT_TRUSTED_PROXIES,
    dailyTokenQuota: values.ASSISTANT_DAILY_TOKEN_QUOTA,
  };
}
