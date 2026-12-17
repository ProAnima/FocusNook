// text/event-stream for the turn stream and the device event stream. One `data:` line of
// JSON per event; comments keep proxies from closing an idle stream.
import type { FastifyReply } from 'fastify';

export type EventStream = {
  send(event: object): void;
  end(): void;
  /** Called once when the client goes away or the stream ends. */
  onClose(listener: () => void): void;
  readonly closed: boolean;
};

const HEARTBEAT_MS = 25_000;

export function openEventStream(reply: FastifyReply): EventStream {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    // nginx: pass events through as they come.
    'x-accel-buffering': 'no',
  });
  res.flushHeaders();
  let closed = false;
  const listeners: (() => void)[] = [];
  const heartbeat = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, HEARTBEAT_MS);
  heartbeat.unref();
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    for (const listener of listeners) listener();
  };
  res.on('close', close);
  return {
    send(event) { if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`); },
    end() { if (!closed) res.end(); close(); },
    onClose(listener) { listeners.push(listener); },
    get closed() { return closed; },
  };
}
