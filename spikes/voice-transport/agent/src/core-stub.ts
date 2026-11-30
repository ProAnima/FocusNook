// AS-D4 spike: stand-in for `app.handleUserTurn` of the future assistant core (ADR 0006).
// The voice worker only forwards the user's text here and speaks the streamed reply;
// it holds no business logic. Modes:
//   CORE_MODE=stub — fixed reply after CORE_STUB_DELAY_MS, isolates transport latency (default)
//   CORE_MODE=byo  — streams a reply from any OpenAI-compatible endpoint with the user's key
//                    (LLM_URL, LLM_MODEL, LLM_API_KEY). The VDS has no GPU: models are BYO
//                    over an API (ADR 0004, 0009), a local Ollama only for experiments.
import { OpenAI } from 'openai';

const MODE = process.env.CORE_MODE ?? 'stub';
const STUB_DELAY_MS = Number(process.env.CORE_STUB_DELAY_MS ?? 300);
export const LLM_URL = process.env.LLM_URL ?? 'http://127.0.0.1:11434/v1';
export const LLM_MODEL = process.env.LLM_MODEL ?? 'qwen3:4b';
const LLM_API_KEY = process.env.LLM_API_KEY ?? 'not-set';

const SYSTEM_PROMPT =
  'Ты голосовой ассистент FocusNook. Отвечай по-русски, коротко, одной-двумя фразами, ' +
  'без списков и разметки: ответ будет озвучен.';

const byoModel = new OpenAI({ baseURL: LLM_URL, apiKey: LLM_API_KEY });

async function* stubReply(userText: string, signal: AbortSignal): AsyncGenerator<string> {
  await new Promise((resolve) => setTimeout(resolve, STUB_DELAY_MS));
  if (signal.aborted) return;
  yield `Вы сказали: ${userText}. `;
  yield 'Это тестовый ответ голосового спайка.';
}

async function* byoReply(userText: string, signal: AbortSignal): AsyncGenerator<string> {
  const stream = await byoModel.chat.completions.create(
    {
      model: LLM_MODEL,
      stream: true,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userText },
      ],
    },
    { signal },
  );
  let insideThink = false;
  for await (const chunk of stream) {
    let text = chunk.choices[0]?.delta?.content ?? '';
    // Reasoning models may emit a <think> block; never speak it.
    if (text.includes('<think>')) insideThink = true;
    if (insideThink) {
      if (!text.includes('</think>')) continue;
      text = text.slice(text.indexOf('</think>') + '</think>'.length);
      insideThink = false;
    }
    if (text) yield text;
  }
}

export function handleUserTurn(userText: string, signal: AbortSignal): AsyncGenerator<string> {
  return MODE === 'stub' ? stubReply(userText, signal) : byoReply(userText, signal);
}
