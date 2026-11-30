// AS-D4 spike: synthetic caller for assumption 4 (end-to-end latency) without a microphone.
// Speaks each phrase from phrases.json (synthesized by Piper through Speaches) into a fresh
// room as a microphone track, then measures end of the phrase → first audible agent frame.
// The agent worker logs its own split ([latency] lines); this script sees the user's view.
import { readFile } from 'node:fs/promises';
import {
  AudioFrame,
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  Room,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource,
  dispose,
  type RemoteTrack,
} from '@livekit/rtc-node';

const TOKEN_URL = process.env.TOKEN_URL ?? 'http://127.0.0.1:7890/token';
const SPEACHES_URL = process.env.SPEACHES_URL ?? 'http://127.0.0.1:8000/v1';
const TTS_MODEL = process.env.TTS_MODEL ?? 'speaches-ai/piper-ru_RU-denis-medium';
const TTS_VOICE = process.env.TTS_VOICE ?? 'denis';
const SAMPLE_RATE = 24000;
const FRAME_MS = 10;
const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000;
const SILENCE_AFTER_MS = Number(process.env.SILENCE_AFTER_MS ?? 6000);
const AUDIBLE_RMS = 300;

async function synthesize(text: string): Promise<Int16Array> {
  const res = await fetch(`${SPEACHES_URL}/audio/speech`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: text, response_format: 'pcm', sample_rate: SAMPLE_RATE }),
  });
  if (!res.ok) throw new Error(`tts ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function rms(frame: AudioFrame): number {
  let sum = 0;
  for (const s of frame.data) sum += s * s;
  return Math.sqrt(sum / Math.max(1, frame.data.length));
}

async function speak(source: AudioSource, pcm: Int16Array): Promise<void> {
  for (let i = 0; i < pcm.length; i += FRAME_SAMPLES) {
    const chunk = new Int16Array(FRAME_SAMPLES);
    chunk.set(pcm.subarray(i, i + FRAME_SAMPLES));
    await source.captureFrame(new AudioFrame(chunk, SAMPLE_RATE, 1, FRAME_SAMPLES));
  }
}

async function silence(source: AudioSource, ms: number): Promise<void> {
  await speak(source, new Int16Array((SAMPLE_RATE * ms) / 1000));
}

type Turn = { phrase: number; audioMs: number; firstAudioMs: number | null };

async function runPhrase(index: number, text: string): Promise<Turn> {
  const pcm = await synthesize(text);
  const { url, token } = (await (await fetch(`${TOKEN_URL}?identity=caller-${index}`)).json()) as { url: string; token: string };
  const room = new Room();
  let spokeEndAt = Number.POSITIVE_INFINITY;
  let firstAudioAt: number | null = null;
  let agentReady: () => void = () => undefined;
  const agentJoined = new Promise<void>((resolve) => (agentReady = resolve));
  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
    if (track.kind !== TrackKind.KIND_AUDIO) return;
    agentReady();
    void (async () => {
      for await (const frame of new AudioStream(track, { sampleRate: SAMPLE_RATE, numChannels: 1 })) {
        if (firstAudioAt === null && Date.now() > spokeEndAt && rms(frame) > AUDIBLE_RMS) firstAudioAt = Date.now();
      }
    })();
  });
  await room.connect(url, token, { autoSubscribe: true, dynacast: false });
  const source = new AudioSource(SAMPLE_RATE, 1);
  const track = LocalAudioTrack.createAudioTrack('mic', source);
  await room.localParticipant?.publishTrack(track, new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }));
  await Promise.race([agentJoined, new Promise((r) => setTimeout(r, 15000))]);
  await silence(source, 1500); // let the agent session settle before speaking
  await speak(source, pcm);
  await source.waitForPlayout();
  spokeEndAt = Date.now();
  await silence(source, SILENCE_AFTER_MS);
  await room.disconnect();
  return {
    phrase: index + 1,
    audioMs: Math.round((pcm.length / SAMPLE_RATE) * 1000),
    firstAudioMs: firstAudioAt === null ? null : firstAudioAt - spokeEndAt,
  };
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
}

const phrases = JSON.parse(await readFile(new URL('../phrases.json', import.meta.url), 'utf8')) as string[];
const turns: Turn[] = [];
for (const [i, text] of phrases.entries()) {
  const turn = await runPhrase(i, text);
  turns.push(turn);
  console.log(`[caller] phrase=${turn.phrase} audio=${turn.audioMs}ms end_of_speech->first_agent_audio=${turn.firstAudioMs ?? 'none'}ms`);
}
const measured = turns.flatMap((t) => (t.firstAudioMs === null ? [] : [t.firstAudioMs]));
console.log(`[caller] n=${measured.length}/${turns.length} p50=${percentile(measured, 50)}ms p90=${percentile(measured, 90)}ms`);
await dispose();
