// OpenAI SDK errors → LlmError, shared by the OpenAI and OpenAI-compatible adapters.
// Decided by the API error code, the SDK class and the HTTP status — never the message.
import OpenAI, { type APIError } from 'openai';
import { LlmError, type LlmErrorKind } from '../../ports/llm.ts';
import { endpointBlockOf } from '../net/guardedFetch.ts';

// API error codes that say more than the status (OpenAI sends 429 for an empty balance too).
const CODES: Readonly<Record<string, LlmErrorKind>> = {
  insufficient_quota: 'billing',
  billing_hard_limit_reached: 'billing',
  invalid_api_key: 'auth',
  model_not_found: 'not_found',
  context_length_exceeded: 'too_large',
  rate_limit_exceeded: 'rate_limit',
  server_error: 'server',
  invalid_prompt: 'invalid_request',
};

const ERROR_CLASSES: readonly (readonly [new (...args: never[]) => APIError, LlmErrorKind])[] = [
  [OpenAI.AuthenticationError, 'auth'],
  [OpenAI.PermissionDeniedError, 'permission'],
  [OpenAI.NotFoundError, 'not_found'],
  [OpenAI.RateLimitError, 'rate_limit'],
  [OpenAI.BadRequestError, 'invalid_request'],
  [OpenAI.ConflictError, 'invalid_request'],
  [OpenAI.UnprocessableEntityError, 'invalid_request'],
];

// Statuses without their own SDK class; compatible servers (OpenRouter) use them.
const STATUSES: Readonly<Record<number, LlmErrorKind>> = {
  402: 'billing',
  408: 'timeout',
  413: 'too_large',
  503: 'overloaded',
  529: 'overloaded',
};

function statusKind(status: number | undefined): LlmErrorKind | undefined {
  if (status === undefined) return undefined;
  return STATUSES[status] ?? (status >= 500 ? 'server' : undefined);
}

type ApiErrorFields = Error & { readonly code: unknown; readonly status: unknown };

function apiErrorKind(err: ApiErrorFields): LlmErrorKind {
  const code = typeof err.code === 'string' ? CODES[err.code] : undefined;
  if (code) return code;
  // Some compatible servers put the HTTP status into `code` of an in-stream error.
  const status = typeof err.status === 'number' ? err.status : typeof err.code === 'number' ? err.code : undefined;
  const byStatus = STATUSES[status ?? 0];
  if (byStatus) return byStatus;
  const match = ERROR_CLASSES.find(([type]) => err instanceof type);
  return match?.[1] ?? statusKind(status) ?? 'server';
}

export function toLlmErrorFromOpenAi(err: unknown, signal: AbortSignal | undefined): LlmError {
  if (err instanceof LlmError) return err;
  if (endpointBlockOf(err)) return new LlmError('endpoint_blocked');
  if (signal?.aborted || err instanceof OpenAI.APIUserAbortError) return new LlmError('cancelled');
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new LlmError('timeout');
  if (err instanceof OpenAI.APIConnectionError) return new LlmError('connection');
  if (err instanceof OpenAI.APIError) {
    const fields: ApiErrorFields = err;
    return new LlmError(apiErrorKind(fields), typeof fields.status === 'number' ? fields.status : undefined);
  }
  // The SDK's own errors while reading the stream (malformed SSE JSON, early end).
  return new LlmError('malformed_output');
}
