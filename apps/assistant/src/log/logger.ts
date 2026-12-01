// Structured logging (pino). Logs carry identifiers, counters and durations only
// (AGENTS.md, metric AM6): fields that may hold user content or secrets are redacted
// at the first three nesting levels, and errors are reduced to type and code,
// because error messages can quote the data that failed to parse.
import { pino, type DestinationStream, type Logger } from 'pino';
import type { LogLevel } from '../config/config.ts';

export const REDACTED_FIELDS = [
  'text', 'content', 'body', 'subject', 'snippet', 'transcript', 'prompt', 'reply',
  'email', 'phone', 'password', 'token', 'accessToken', 'refreshToken', 'apiKey',
  'api_key', 'secret', 'authorization', 'cookie', 'databaseUrl', 'masterKeys',
  'syncInternalSecret',
] as const;

const REDACT_PATHS = REDACTED_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]);

type SafeError = { readonly type: string; readonly code?: string };

export function safeError(value: unknown): SafeError {
  if (!(value instanceof Error)) return { type: typeof value };
  const code = (value as { code?: unknown }).code;
  return typeof code === 'string' ? { type: value.name, code } : { type: value.name };
}

export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  const options = {
    level,
    base: { service: 'assistant' },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    serializers: { err: safeError, error: safeError },
  };
  return destination ? pino(options, destination) : pino(options);
}
