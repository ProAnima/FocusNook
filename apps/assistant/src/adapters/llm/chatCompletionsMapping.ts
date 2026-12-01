// Translation between the LlmProvider port and the Chat Completions API — the common
// denominator of OpenAI-compatible servers (OpenRouter, vLLM, Ollama, LM Studio …).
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

type Message = OpenAI.Chat.ChatCompletionMessageParam;
type Chunk = OpenAI.Chat.ChatCompletionChunk;

export const OPENAI_COMPATIBLE_PROVIDER_ID = 'openai_compatible';

function userMessages(message: LlmUserMessage): Message[] {
  return message.parts.map((part): Message =>
    part.type === 'text'
      ? { role: 'user', content: part.text }
      : { role: 'tool', tool_call_id: part.callId, content: part.isError ? `[tool error] ${part.content}` : part.content },
  );
}

function assistantMessage(message: LlmAssistantMessage): Message {
  const text = message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  const calls = message.parts.flatMap((part) =>
    part.type === 'tool_call'
      ? [{ id: part.id, type: 'function' as const, function: { name: part.name, arguments: JSON.stringify(part.input) } }]
      : [],
  );
  return { role: 'assistant', content: text === '' ? null : text, ...(calls.length > 0 ? { tool_calls: calls } : {}) };
}

export function toChatParams(request: LlmRequest): OpenAI.Chat.ChatCompletionCreateParamsStreaming {
  const messages: Message[] = [{ role: 'system', content: request.system }];
  for (const message of request.messages) {
    if (message.role === 'user') messages.push(...userMessages(message));
    else messages.push(assistantMessage(message));
  }
  return {
    model: request.model,
    messages,
    ...(request.tools.length === 0
      ? {}
      : {
          tools: request.tools.map((tool) => ({
            type: 'function' as const,
            function: { name: tool.name, description: tool.description, parameters: { ...tool.inputSchema, type: 'object' } },
          })),
        }),
    // `max_tokens`, not `max_completion_tokens`: older compatible servers know only this one.
    max_tokens: request.maxOutputTokens,
    stream: true,
    stream_options: { include_usage: true },
  };
}

type PendingCall = { id: string; name: string; arguments: string };

/** Accumulates streamed chunks into one turn. */
export class ChatTurnBuilder {
  #text = '';
  #refused = false;
  #finish: OpenAI.Chat.ChatCompletionChunk.Choice['finish_reason'] = null;
  #usage: OpenAI.CompletionUsage | undefined;
  readonly #calls = new Map<number, PendingCall>();

  /** Returns the text delta of this chunk, if any. */
  add(chunk: Chunk): string | undefined {
    if (chunk.usage) this.#usage = chunk.usage;
    const choice = chunk.choices[0];
    if (!choice) return undefined;
    if (choice.finish_reason) this.#finish = choice.finish_reason;
    const delta = choice.delta;
    if (delta.refusal) this.#refused = true;
    for (const call of delta.tool_calls ?? []) {
      const pending = this.#calls.get(call.index) ?? { id: '', name: '', arguments: '' };
      if (call.id) pending.id = call.id;
      if (call.function?.name) pending.name += call.function.name;
      if (call.function?.arguments) pending.arguments += call.function.arguments;
      this.#calls.set(call.index, pending);
    }
    if (delta.content) {
      this.#text += delta.content;
      return delta.content;
    }
    return undefined;
  }

  get finished(): boolean {
    return this.#finish !== null;
  }

  build(): LlmTurn {
    const parts: (LlmTextPart | LlmToolCallPart)[] = this.#text === '' ? [] : [{ type: 'text', text: this.#text }];
    const calls = [...this.#calls.entries()].sort(([a], [b]) => a - b);
    for (const [index, call] of calls) {
      parts.push({ type: 'tool_call', id: call.id || `call_${index}`, name: call.name, input: parseArguments(call.arguments) });
    }
    const stopReason = this.#stopReason(calls.length > 0);
    const cacheRead = this.#usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const turn: LlmTurn = {
      message: { role: 'assistant', parts },
      stopReason,
      usage: {
        // prompt_tokens includes cached tokens; the port wants them apart.
        inputTokens: Math.max(0, (this.#usage?.prompt_tokens ?? 0) - cacheRead),
        outputTokens: this.#usage?.completion_tokens ?? 0,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: 0,
      },
    };
    return stopReason === 'refusal' ? { ...turn, refusalCategory: null } : turn;
  }

  #stopReason(hasCalls: boolean): LlmStopReason {
    if (this.#refused || this.#finish === 'content_filter') return 'refusal';
    if (this.#finish === 'length') return 'max_tokens';
    // Some servers end a tool turn with `stop`: the calls decide.
    return hasCalls ? 'tool_use' : 'end_turn';
  }
}

function parseArguments(raw: string): unknown {
  try {
    return raw === '' ? {} : (JSON.parse(raw) as unknown);
  } catch {
    throw new LlmError('malformed_output');
  }
}
