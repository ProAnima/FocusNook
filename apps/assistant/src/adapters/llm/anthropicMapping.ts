// Translation between the LlmProvider port and the Anthropic Messages API.
import Anthropic, { type APIError } from '@anthropic-ai/sdk';
import {
  LlmError,
  type LlmAssistantMessage,
  type LlmErrorKind,
  type LlmMessage,
  type LlmRequest,
  type LlmStopReason,
  type LlmToolCallPart,
  type LlmTextPart,
  type LlmTurn,
} from '../../ports/llm.ts';

export const ANTHROPIC_PROVIDER_ID = 'anthropic';

function userContent(message: Extract<LlmMessage, { role: 'user' }>): Anthropic.ContentBlockParam[] {
  return message.parts.map((part) =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'tool_result', tool_use_id: part.callId, content: part.content, is_error: part.isError },
  );
}

function assistantContent(message: LlmAssistantMessage): Anthropic.ContentBlockParam[] {
  // Our own earlier response, replayed verbatim: thinking blocks must come back
  // unchanged for tool loops, and the cached prefix stays byte-identical.
  if (message.native?.provider === ANTHROPIC_PROVIDER_ID && Array.isArray(message.native.content)) {
    return message.native.content as Anthropic.ContentBlockParam[];
  }
  return message.parts.map((part) =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'tool_use', id: part.id, name: part.name, input: part.input },
  );
}

export function toMessageParams(request: LlmRequest): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: request.model,
    max_tokens: request.maxOutputTokens,
    system: [{ type: 'text', text: request.system }],
    messages: request.messages.map((message) =>
      message.role === 'user'
        ? { role: 'user', content: userContent(message) }
        : { role: 'assistant', content: assistantContent(message) },
    ),
    // Streamed requests with client tools: stream tool input as generated. The caller
    // validates every input against its schema before running it (LlmToolCallPart).
    tools: request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: { ...tool.inputSchema, type: 'object' },
      eager_input_streaming: true,
    })),
    // Automatic caching: the breakpoint follows the last cacheable block, so the system
    // prompt, tools and the conversation so far are reused on the next turn.
    cache_control: { type: 'ephemeral' },
  };
}

const STOP_REASONS: Record<Anthropic.StopReason, LlmStopReason> = {
  end_turn: 'end_turn',
  stop_sequence: 'end_turn',
  tool_use: 'tool_use',
  max_tokens: 'max_tokens',
  refusal: 'refusal',
  model_context_window_exceeded: 'context_exhausted',
  pause_turn: 'paused',
};

export function toTurn(message: Anthropic.Message): LlmTurn {
  const parts: (LlmTextPart | LlmToolCallPart)[] = [];
  for (const block of message.content) {
    if (block.type === 'text') parts.push({ type: 'text', text: block.text });
    else if (block.type === 'tool_use') parts.push({ type: 'tool_call', id: block.id, name: block.name, input: block.input });
  }
  const stopReason = message.stop_reason === null ? 'end_turn' : STOP_REASONS[message.stop_reason];
  const turn: LlmTurn = {
    message: { role: 'assistant', parts, native: { provider: ANTHROPIC_PROVIDER_ID, content: message.content } },
    stopReason,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    },
  };
  // Only the category: the explanation is provider prose and stays out of our data.
  return stopReason === 'refusal' ? { ...turn, refusalCategory: message.stop_details?.category ?? null } : turn;
}

// Most specific first: Overloaded/ServiceUnavailable/GatewayTimeout extend InternalServerError.
const ERROR_CLASSES: readonly (readonly [new (...args: never[]) => APIError, LlmErrorKind])[] = [
  [Anthropic.AuthenticationError, 'auth'],
  [Anthropic.PermissionDeniedError, 'permission'],
  [Anthropic.PaymentRequiredError, 'billing'],
  [Anthropic.NotFoundError, 'not_found'],
  [Anthropic.ContentTooLargeError, 'too_large'],
  [Anthropic.RequestTimeoutError, 'timeout'],
  [Anthropic.RateLimitError, 'rate_limit'],
  [Anthropic.OverloadedError, 'overloaded'],
  [Anthropic.InternalServerError, 'server'],
  [Anthropic.BadRequestError, 'invalid_request'],
  [Anthropic.UnprocessableEntityError, 'invalid_request'],
];

// An `error` event inside an already open stream carries no HTTP status, only its type.
const STREAM_ERROR_TYPES: Readonly<Record<string, LlmErrorKind>> = {
  overloaded_error: 'overloaded',
  rate_limit_error: 'rate_limit',
  api_error: 'server',
  invalid_request_error: 'invalid_request',
};

/** Decided by error class, HTTP status and API error type, never by message text. */
export function toLlmError(err: unknown, signal: AbortSignal | undefined): LlmError {
  if (err instanceof LlmError) return err;
  if (signal?.aborted || err instanceof Anthropic.APIUserAbortError) return new LlmError('cancelled');
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new LlmError('timeout');
  if (err instanceof Anthropic.APIConnectionError) return new LlmError('connection');
  if (err instanceof Anthropic.APIError) {
    const status = typeof err.status === 'number' ? err.status : undefined;
    const match = ERROR_CLASSES.find(([type]) => err instanceof type);
    if (match) return new LlmError(match[1], status);
    const kind = err.type === null ? undefined : STREAM_ERROR_TYPES[err.type];
    return new LlmError(kind ?? 'server', status);
  }
  // Anything else is the SDK's own AnthropicError from reading the stream: it ended
  // early or a tool input could not be parsed (the SDK uses one class for both).
  return new LlmError('malformed_output');
}
