// AS-D4 spike: per-turn latency from the agent's view — end of user speech → agent starts speaking.
// Logs one line per turn; `measure/summary.ts` (or a manual read) turns them into p50/p90.
import { voice } from '@livekit/agents';

export function attachLatencyProbe(session: voice.AgentSession): void {
  let userStoppedAt: number | undefined;
  let transcribedAt: number | undefined;

  session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
    if (ev.oldState === 'speaking' && ev.newState === 'listening') {
      userStoppedAt = Date.now();
      transcribedAt = undefined;
    }
  });

  session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
    if (ev.isFinal && userStoppedAt !== undefined && transcribedAt === undefined) {
      transcribedAt = Date.now();
    }
  });

  session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
    if (ev.newState !== 'speaking' || userStoppedAt === undefined) return;
    const now = Date.now();
    const stt = transcribedAt !== undefined ? transcribedAt - userStoppedAt : -1;
    console.log(`[latency] end_of_speech->final_stt=${stt}ms end_of_speech->agent_speaking=${now - userStoppedAt}ms`);
    userStoppedAt = undefined;
  });
}
