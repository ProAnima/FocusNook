// Replays recorded provider HTTP responses through an SDK's `fetch` option (no network).
import { readFileSync } from 'node:fs';

export type Reply = { readonly status: number; readonly body: string; readonly contentType: string };

const FIXTURES = new URL('../fixtures/', import.meta.url);

export function fixture(path: string): string {
  return readFileSync(new URL(path, FIXTURES), 'utf8');
}

export function sseReply(path: string): Reply {
  return { status: 200, body: fixture(path), contentType: 'text/event-stream' };
}

export function jsonReply(status: number, body: unknown): Reply {
  return { status, body: JSON.stringify(body), contentType: 'application/json' };
}

export type Replayer = {
  readonly fetch: typeof fetch;
  /** Request bodies, parsed as JSON (empty object for GET). */
  readonly sent: Record<string, unknown>[];
  readonly urls: string[];
  readonly headers: Headers[];
  readonly signals: (AbortSignal | null | undefined)[];
};

export function replaying(...replies: Reply[]): Replayer {
  const sent: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const headers: Headers[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const replay = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    urls.push(input instanceof Request ? input.url : input.toString());
    headers.push(new Headers(init?.headers));
    signals.push(init?.signal);
    sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>);
    const reply = replies[Math.min(sent.length - 1, replies.length - 1)];
    if (!reply) return Promise.reject(new Error('no reply configured'));
    const responseHeaders = { 'content-type': reply.contentType, 'x-request-id': 'req_fixture' };
    return Promise.resolve(new Response(reply.body, { status: reply.status, headers: responseHeaders }));
  };
  return { fetch: replay, sent, urls, headers, signals };
}
