// AS-D4 spike: serves the test page and issues LiveKit tokens for the local dev server.
// Dev keys only (livekit-server --dev): never reuse this outside the spike.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { AccessToken } from 'livekit-server-sdk';

const PORT = 7890;
const LIVEKIT_URL = process.env.LIVEKIT_URL ?? 'ws://127.0.0.1:7880';
const API_KEY = process.env.LIVEKIT_API_KEY ?? 'devkey';
const API_SECRET = process.env.LIVEKIT_API_SECRET ?? 'secret';
// A fresh room per connection: LiveKit dispatches the agent when a room is created,
// so reusing a room that is still alive would leave the new session without an agent.
const roomName = (): string => `voice-spike-${Date.now()}`;

const clientDir = fileURLToPath(new URL('../../client/', import.meta.url));
const umdPath = fileURLToPath(
  new URL('../node_modules/livekit-client/dist/livekit-client.umd.js', import.meta.url),
);

async function issueToken(identity: string): Promise<string> {
  const token = new AccessToken(API_KEY, API_SECRET, { identity, ttl: '1h' });
  token.addGrant({ roomJoin: true, room: roomName(), canPublish: true, canSubscribe: true });
  return token.toJwt();
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  try {
    if (url.pathname === '/token') {
      const identity = url.searchParams.get('identity') ?? `user-${Date.now()}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ url: LIVEKIT_URL, token: await issueToken(identity) }));
    } else if (url.pathname === '/livekit-client.umd.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(await readFile(umdPath));
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(await readFile(`${clientDir}index.html`));
    }
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`spike page: http://127.0.0.1:${PORT}`));
