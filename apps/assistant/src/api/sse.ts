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
/** A client this far behind is not reading: the stream ends instead of buffering more. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

export type EventStreamOptions = {
  /** The stream ends after this long; the client reconnects and is checked again. */
  readonly maxLifetimeMs?: number;
};

export function openEventStream(reply: FastifyReply, options: EventStreamOptions = {}): EventStream {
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
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    for (const listener of listeners) listener();
  };
  const end = () => {
    if (!closed) res.end();
    close();
  };
  const write = (chunk: string) => {
    if (closed) return;
    if (res.writableLength > MAX_BUFFERED_BYTES) return end();
    res.write(chunk);
  };
  const heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);
  heartbeat.unref();
  const lifetime = options.maxLifetimeMs === undefined ? undefined : setTimeout(end, options.maxLifetimeMs);
  lifetime?.unref();
  res.on('close', close);
  return {
    send(event) { write(`data: ${JSON.stringify(event)}\n\n`); },
    end,
    onClose(listener) { listeners.push(listener); },
    get closed() { return closed; },
  };
}
