// Port to a language model (ADR 0009: the user's own key, any supported provider).
// Provider-neutral: adapters in src/adapters/llm/ translate to and from their SDK.

export type LlmToolSpec = {
  readonly name: string;
  readonly description: string;
  /** JSON Schema of the input object. */
  readonly inputSchema: Readonly<Record<string, unknown>>;
};

export type LlmTextPart = { readonly type: 'text'; readonly text: string };

/**
 * A tool call as the model produced it. `input` is NOT validated: the caller checks it
 * against the tool's schema before running anything (streamed tool input may be
 * truncated or malformed), and never runs the calls of a turn that ended with
 * `max_tokens` or `refusal`.
 */
export type LlmToolCallPart = {
  readonly type: 'tool_call';
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
};

export type LlmToolResultPart = {
  readonly type: 'tool_result';
  readonly callId: string;
  readonly content: string;
  readonly isError: boolean;
};

/**
 * The provider's own content of an assistant turn (for Anthropic: all blocks, thinking
 * included). Opaque to the core; stored with the turn and sent back unchanged to the
 * same provider, which keeps reasoning valid across tool calls and the cached prefix
 * byte-identical. Another provider ignores it and uses `parts`.
 */
export type LlmNativeContent = { readonly provider: string; readonly content: unknown };

export type LlmUserMessage = {
  readonly role: 'user';
  readonly parts: readonly (LlmTextPart | LlmToolResultPart)[];
};

export type LlmAssistantMessage = {
  readonly role: 'assistant';
  readonly parts: readonly (LlmTextPart | LlmToolCallPart)[];
  readonly native?: LlmNativeContent;
};

export type LlmMessage = LlmUserMessage | LlmAssistantMessage;

export type LlmRequest = {
  readonly model: string;
  /** Stable instructions first: providers that cache prefixes reuse them across turns. */
  readonly system: string;
  readonly messages: readonly LlmMessage[];
  /** Keep the order stable between turns: it is part of the cached prefix. */
  readonly tools: readonly LlmToolSpec[];
  readonly maxOutputTokens: number;
  /** Aborting cancels the call (barge-in, user cancel); the stream ends with LlmError 'cancelled'. */
  readonly signal?: AbortSignal;
};

export const LLM_STOP_REASONS = [
  'end_turn', // finished; also a stop sequence
  'tool_use', // wants the tool calls in `message.parts` run
  'max_tokens', // cut off: text is partial, tool calls must not run
  'refusal', // declined by the provider's policy: tool calls must not run
  'context_exhausted', // the context window is full
  'paused', // provider paused a long turn: send the turn back to continue
] as const;
export type LlmStopReason = (typeof LLM_STOP_REASONS)[number];

/** Disjoint counts: `inputTokens` excludes the cache reads and writes, whatever the provider reports. */
export type LlmUsage = {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
};

export type LlmTurn = {
  readonly message: LlmAssistantMessage;
  readonly stopReason: LlmStopReason;
  readonly usage: LlmUsage;
  /** Set when stopReason is 'refusal': the provider's category, if it named one. */
  readonly refusalCategory?: string | null;
};

export type LlmEvent =
  | { readonly type: 'text_delta'; readonly text: string }
  | { readonly type: 'turn_complete'; readonly turn: LlmTurn };

export type LlmCapabilities = {
  readonly tools: boolean;
  readonly promptCaching: boolean;
  /** The provider returns reasoning that must be replayed (see LlmNativeContent). */
  readonly reasoning: boolean;
};

export interface LlmProvider {
  /** Stable id for usage accounting and LlmNativeContent, e.g. `anthropic`. */
  readonly id: string;
  readonly capabilities: LlmCapabilities;
  /**
   * Text deltas as they arrive, then exactly one `turn_complete`. Failures throw LlmError.
   * Stopping the iteration early (break/return) cancels the underlying request.
   */
  stream(request: LlmRequest): AsyncIterable<LlmEvent>;
}

export const LLM_ERROR_KINDS = [
  'auth', // the key is invalid or revoked
  'permission', // the key may not use this model or feature
  'billing', // the user's provider account cannot pay
  'not_found', // unknown model
  'invalid_request', // our request was rejected: a bug, not the user's fault
  'too_large', // request exceeds the provider's size limit
  'rate_limit',
  'overloaded',
  'server',
  'connection',
  'timeout',
  // The stream is unusable: it ended early or could not be parsed (e.g. broken tool
  // input JSON). SDKs do not tell these apart by type; either way, re-issue the turn.
  'malformed_output',
  'cancelled',
  // The user's endpoint resolves to a private or service network, redirects, or is not
  // https (SSRF guard, ADR 0004). Not retryable: the endpoint itself must change.
  'endpoint_blocked',
] as const;
export type LlmErrorKind = (typeof LLM_ERROR_KINDS)[number];

const RETRYABLE: ReadonlySet<LlmErrorKind> = new Set([
  'rate_limit', 'overloaded', 'server', 'connection', 'timeout', 'malformed_output',
]);

/** Decisions are made on `kind`, never on the message: it carries no provider text. */
export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly retryable: boolean;
  readonly status: number | undefined;

  constructor(kind: LlmErrorKind, status?: number) {
    super(`llm call failed: ${kind}`);
    this.name = 'LlmError';
    this.kind = kind;
    this.retryable = RETRYABLE.has(kind);
    this.status = status;
  }

  /** For logs: `code` is what safeError() keeps. */
  get code(): string {
    return this.kind;
  }
}
