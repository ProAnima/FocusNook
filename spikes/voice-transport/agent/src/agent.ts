// AS-D4 spike voice worker: VAD + STT + TTS from the free self-hosted CPU stack (ADR 0009),
// with the LLM node replaced by a call into the core stub (assumption 3 of the spike).
import { ReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import {
  type JobContext,
  type JobProcess,
  ServerOptions,
  cli,
  defineAgent,
  llm,
  voice,
} from '@livekit/agents';
import * as openai from '@livekit/agents-plugin-openai';
import * as silero from '@livekit/agents-plugin-silero';
import { LLM_MODEL, LLM_URL, handleUserTurn } from './core-stub.ts';
import { attachLatencyProbe } from './latency.ts';

const SPEACHES_URL = process.env.SPEACHES_URL ?? 'http://127.0.0.1:8000/v1';
// STT_URL=http://127.0.0.1:8010/v1 switches to T-one (stt-bench/tone_server.py).
const STT_URL = process.env.STT_URL ?? SPEACHES_URL;
const STT_MODEL = process.env.STT_MODEL ?? 'Systran/faster-whisper-small';
// Silence the VAD waits before it closes the turn (Silero default 0.55 s).
const VAD_MIN_SILENCE = Number(process.env.VAD_MIN_SILENCE ?? 0.55);
// With VAD turn detection the turn closes after max(VAD silence, minDelay); default 500 ms.
const ENDPOINT_MIN_DELAY_MS = Number(process.env.ENDPOINT_MIN_DELAY_MS ?? 500);
const TTS_MODEL = process.env.TTS_MODEL ?? 'speaches-ai/piper-ru_RU-irina-medium';
const TTS_VOICE = process.env.TTS_VOICE ?? 'irina';
const TTS_SAMPLE_RATE = Number(process.env.TTS_SAMPLE_RATE ?? 24000);

function lastUserText(chatCtx: llm.ChatContext): string {
  for (let i = chatCtx.items.length - 1; i >= 0; i -= 1) {
    const item = chatCtx.items[i];
    if (item instanceof llm.ChatMessage && item.role === 'user') return item.textContent ?? '';
  }
  return '';
}

class CoreBackedAgent extends voice.Agent {
  constructor() {
    super({ instructions: 'Ответы формирует ядро ассистента (заглушка спайка).' });
  }

  // Replaces the framework's LLM call: the worker forwards the turn and streams the reply.
  override async llmNode(chatCtx: llm.ChatContext): Promise<ReadableStream<string>> {
    const userText = lastUserText(chatCtx);
    const abort = new AbortController();
    const replies = handleUserTurn(userText, abort.signal);
    return new ReadableStream<string>({
      async pull(controller) {
        const next = await replies.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel() {
        abort.abort(); // barge-in: the framework cancels the stream, we cancel the core call
        console.log(`[core] cancelled turn: ${new Date().toISOString()}`);
      },
    });
  }
}

export default defineAgent({
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load({ minSilenceDuration: VAD_MIN_SILENCE });
  },
  entry: async (ctx: JobContext) => {
    const speaches = { baseURL: SPEACHES_URL, apiKey: 'speaches' };
    const session = new voice.AgentSession({
      vad: ctx.proc.userData.vad as silero.VAD,
      stt: new openai.STT({
        baseURL: STT_URL,
        apiKey: 'local',
        model: STT_MODEL,
        language: 'ru',
        useRealtime: false,
      }),
      tts: new openai.TTS({
        ...speaches,
        model: TTS_MODEL,
        voice: TTS_VOICE as openai.TTSOptions['voice'],
        sampleRate: TTS_SAMPLE_RATE,
      }),
      // Placeholder so the pipeline runs; the reply itself comes from CoreBackedAgent.llmNode.
      llm: new openai.LLM({ baseURL: LLM_URL, apiKey: 'unused', model: LLM_MODEL }),
      // Left unset, both the turn detector and 'adaptive' interruption call LiveKit Cloud
      // inference with the user's audio. Self-hosted only (ADR 0001, 0009): end of turn
      // and barge-in are decided locally by VAD.
      turnHandling: {
        turnDetection: 'vad',
        interruption: { mode: 'vad' },
        endpointing: { minDelay: ENDPOINT_MIN_DELAY_MS },
      },
    });
    attachLatencyProbe(session);
    await session.start({ agent: new CoreBackedAgent(), room: ctx.room });
    await ctx.connect();
  },
});

cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url) }));
