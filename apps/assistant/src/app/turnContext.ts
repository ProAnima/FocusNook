// What the model sees, ordered from stable to changing so provider prefix caches hit from
// turn to turn (docs/assistant-agent.md §2): system prompt, tools, history, then the new
// message with the local time at the very end (time in the system prompt would break the
// cache every minute).
import { DATA_BLOCK_RULE } from '../domain/dataBlock.ts';
import type { LlmMessage, LlmUserMessage } from '../ports/llm.ts';

export const SYSTEM_PROMPT = [
  'You are FocusNook, the personal assistant inside the FocusNook day planner.',
  'Answer in the language of the person. Be brief and concrete; no filler.',
  'Use tools to read or change the planner; never claim an action you did not perform.',
  'Dates of tasks are local (YYYY-MM-DD); reminder times are local wall-clock time (YYYY-MM-DDTHH:MM).',
  'If a request is ambiguous (which task, which day), ask one short question instead of guessing.',
  'Some actions need the person to confirm them in the app; when a tool says so, tell them it is waiting for confirmation.',
  DATA_BLOCK_RULE,
].join('\n');

/** The person's local clock at the moment of the turn, computed by the caller. */
export type LocalNow = {
  readonly date: string; // YYYY-MM-DD
  readonly time: string; // HH:MM
  readonly weekday: string; // e.g. Wednesday
  readonly utcOffset: string; // e.g. +03:00
};

export function serviceBlock(now: LocalNow, channel: string): string {
  return `[context] local date ${now.date} (${now.weekday}), time ${now.time}, UTC${now.utcOffset}, channel ${channel}`;
}

export function userMessage(text: string, now: LocalNow, channel: string): LlmUserMessage {
  return {
    role: 'user',
    parts: [
      { type: 'text', text },
      { type: 'text', text: serviceBlock(now, channel) },
    ],
  };
}

export function withUserMessage(history: readonly LlmMessage[], message: LlmUserMessage): LlmMessage[] {
  return [...history, message];
}
