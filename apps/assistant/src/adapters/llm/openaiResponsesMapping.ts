// Translation between the LlmProvider port and the OpenAI Responses API.
// Stateless by design (docs/assistant-spikes/chatgpt-sign-in.md): `store: false`, the
// conversation lives with us, and reasoning comes back encrypted so it can be replayed.
import type OpenAI from 'openai';
import {
  LlmError,
  type LlmAssistantMessage,
  type LlmRequest,
  type LlmStopReason,
  type LlmTextPart,
  type LlmToolCallPart,
  type LlmTurn,
  type LlmUserMessage,
} from '../../ports/llm.ts';

type InputItem = OpenAI.Responses.ResponseInputItem;
type OutputItem = OpenAI.Responses.ResponseOutputItem;

export const OPENAI_PROVIDER_ID = 'openai';

function userItems(message: LlmUserMessage): InputItem[] {
  const items: InputItem[] = [];
  let text: OpenAI.Responses.ResponseInputText[] = [];
  const flush = (): void => {
    if (text.length > 0) items.push({ role: 'user', content: text });
    text = [];
  };
  for (const part of message.parts) {
    if (part.type === 'text') {
      text.push({ type: 'input_text', text: part.text });
      continue;
    }
    flush();
    // The Responses API has no error flag on tool output: say it in the output itself.
    const output = part.isError ? `[tool error] ${part.content}` : part.content;
    items.push({ type: 'function_call_output', call_id: part.callId, output });
  }
  flush();
  return items;
}

function assistantItems(message: LlmAssistantMessage): InputItem[] {
  // Our own earlier output, verbatim: encrypted reasoning items must come back with the
  // calls they led to, or the model loses its chain of thought between tool calls.
  if (message.native?.provider === OPENAI_PROVIDER_ID && Array.isArray(message.native.content)) {
    return message.native.content as InputItem[];
  }
  return message.parts.map((part): InputItem =>
    part.type === 'text'
      ? { role: 'assistant', content: part.text }
      : { type: 'function_call', call_id: part.id, name: part.name, arguments: JSON.stringify(part.input) },
  );
}

export function toResponseParams(request: LlmRequest): OpenAI.Responses.ResponseCreateParamsStreaming {
  return {
    model: request.model,
    instructions: request.system,
    input: request.messages.flatMap((message) => (message.role === 'user' ? userItems(message) : assistantItems(message))),
    tools: request.tools.map((tool) => ({
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: { ...tool.inputSchema, type: 'object' },
      // Our schemas are not written for strict mode; the agent loop validates inputs.
      strict: false,
    })),
    max_output_tokens: request.maxOutputTokens,
    store: false,
    include: ['reasoning.encrypted_content'],
    stream: true,
  };
}

function parseArguments(raw: string): unknown {
  try {
    return raw === '' ? {} : (JSON.parse(raw) as unknown);
  } catch {
    // Same as a broken stream: the turn has to be issued again.
    throw new LlmError('malformed_output');
  }
}

type Collected = { parts: (LlmTextPart | LlmToolCallPart)[]; refused: boolean };

function collect(output: readonly OutputItem[]): Collected {
  const collected: Collected = { parts: [], refused: false };
  for (const item of output) {
    if (item.type === 'function_call') {
      collected.parts.push({ type: 'tool_call', id: item.call_id, name: item.name, input: parseArguments(item.arguments) });
    } else if (item.type === 'message') {
      for (const content of item.content) {
        if (content.type === 'output_text') collected.parts.push({ type: 'text', text: content.text });
        else collected.refused = true; // the refusal text is provider prose: not kept
      }
    }
  }
  return collected;
}

function stopReasonOf(response: OpenAI.Responses.Response, collected: Collected): LlmStopReason {
  if (collected.refused) return 'refusal';
  if (response.status === 'incomplete') {
    const reason = response.incomplete_details?.reason;
    return reason === 'content_filter' ? 'refusal' : 'max_tokens';
  }
  return collected.parts.some((part) => part.type === 'tool_call') ? 'tool_use' : 'end_turn';
}

export function toTurn(response: OpenAI.Responses.Response): LlmTurn {
  const collected = collect(response.output);
  const stopReason = stopReasonOf(response, collected);
  const usage = response.usage;
  // OpenAI reports cached tokens as a part of input_tokens; the port wants them apart.
  const cacheRead = usage?.input_tokens_details.cached_tokens ?? 0;
  const cacheWrite = usage?.input_tokens_details.cache_write_tokens ?? 0;
  const turn: LlmTurn = {
    message: {
      role: 'assistant',
      parts: collected.parts,
      native: { provider: OPENAI_PROVIDER_ID, content: response.output },
    },
    stopReason,
    usage: {
      inputTokens: Math.max(0, (usage?.input_tokens ?? 0) - cacheRead - cacheWrite),
      outputTokens: usage?.output_tokens ?? 0,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
    },
  };
  return stopReason === 'refusal' ? { ...turn, refusalCategory: null } : turn;
}

// `response.failed` codes that are a policy decision rather than a failure.
const POLICY_CODES: ReadonlySet<string> = new Set(['bio_policy', 'misalignment_policy_violation', 'image_content_policy_violation']);

/** A failed response: a refusal turn for policy codes, otherwise an LlmError. */
export function failedResponse(response: OpenAI.Responses.Response): LlmTurn | LlmError {
  const code = response.error?.code;
  if (code && POLICY_CODES.has(code)) {
    const turn = toTurn({ ...response, output: [] });
    return { ...turn, stopReason: 'refusal', refusalCategory: code };
  }
  if (code === 'rate_limit_exceeded') return new LlmError('rate_limit');
  if (code === 'server_error' || code === undefined) return new LlmError('server');
  return new LlmError('invalid_request');
}
