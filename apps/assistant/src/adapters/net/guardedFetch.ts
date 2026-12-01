// fetch for endpoints a user typed in (OpenAI-compatible base URLs): the SSRF guard of
// ADR 0004. Checked on every request, not only when the endpoint is saved:
//   - the URL: https only, no credentials in it, IP literals must be public;
//   - DNS: every resolved address must be public, and the connection goes to exactly
//     the address that was checked (the check runs inside the socket's own lookup), so a
//     name that re-resolves to 127.0.0.1 after the check (DNS rebinding) cannot slip by;
//   - redirects are never followed.
// Operator-configured endpoints (ADR 0009: self-hosted services on a private network)
// use OPERATOR_ENDPOINT, which allows private networks and http.
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { Agent, fetch as undiciFetch } from 'undici';
import { ipLiteralOf, isNonPublicAddress } from './addressPolicy.ts';

export const ENDPOINT_BLOCK_REASONS = ['scheme', 'credentials_in_url', 'private_address', 'redirect', 'unresolvable'] as const;
export type EndpointBlockReason = (typeof ENDPOINT_BLOCK_REASONS)[number];

export class EndpointBlockedError extends Error {
  readonly reason: EndpointBlockReason;

  constructor(reason: EndpointBlockReason) {
    super(`endpoint blocked: ${reason}`);
    this.name = 'EndpointBlockedError';
    this.reason = reason;
  }

  get code(): string {
    return `endpoint_${this.reason}`;
  }
}

export type EndpointPolicy = { readonly allowPrivateNetworks: boolean; readonly allowHttp: boolean };
export const USER_ENDPOINT: EndpointPolicy = { allowPrivateNetworks: false, allowHttp: false };
export const OPERATOR_ENDPOINT: EndpointPolicy = { allowPrivateNetworks: true, allowHttp: true };

export type ResolvedAddress = { readonly address: string; readonly family: 4 | 6 };
/** Name resolution; tests replace it to simulate rebinding without real DNS. */
export type Resolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;

const systemResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) reject(new EndpointBlockedError('unresolvable'));
      else resolve(addresses.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 })));
    });
  });

export type GuardedFetchOptions = { readonly policy: EndpointPolicy; readonly resolver?: Resolver };

/** Throws EndpointBlockedError if the URL itself is not allowed (before any DNS). */
export function checkEndpointUrl(url: URL, policy: EndpointPolicy): void {
  const httpsOnly = url.protocol === 'https:';
  if (!httpsOnly && !(policy.allowHttp && url.protocol === 'http:')) throw new EndpointBlockedError('scheme');
  if (url.username !== '' || url.password !== '') throw new EndpointBlockedError('credentials_in_url');
  const literal = ipLiteralOf(url.hostname);
  if (literal !== null && !policy.allowPrivateNetworks && isNonPublicAddress(literal)) {
    throw new EndpointBlockedError('private_address');
  }
}

async function checkedAddresses(resolver: Resolver, hostname: string, policy: EndpointPolicy): Promise<readonly ResolvedAddress[]> {
  const addresses = await resolver(hostname);
  if (addresses.length === 0) throw new EndpointBlockedError('unresolvable');
  // All of them: the socket may try any (happy eyeballs), so one private address blocks.
  if (!policy.allowPrivateNetworks && addresses.some((a) => isNonPublicAddress(a.address))) {
    throw new EndpointBlockedError('private_address');
  }
  return addresses;
}

/** Resolve and check a URL now: a cheap early answer when the user saves an endpoint. */
export async function preflightEndpoint(url: URL, options: GuardedFetchOptions): Promise<void> {
  checkEndpointUrl(url, options.policy);
  if (ipLiteralOf(url.hostname) !== null) return;
  await checkedAddresses(options.resolver ?? systemResolver, url.hostname, options.policy);
}

type LookupCallback = (err: Error | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(resolver: Resolver, policy: EndpointPolicy) {
  return (hostname: string, options: LookupOptions, callback: LookupCallback): void => {
    checkedAddresses(resolver, hostname, policy).then(
      (addresses) => {
        const first = addresses[0];
        if (options.all === true) callback(null, addresses.map((a) => ({ address: a.address, family: a.family })));
        else if (first) callback(null, first.address, first.family);
      },
      (err: unknown) => callback(err instanceof Error ? err : new EndpointBlockedError('unresolvable'), ''),
    );
  };
}

export type GuardedFetch = typeof fetch & { close(): Promise<void> };

export function createGuardedFetch(options: GuardedFetchOptions): GuardedFetch {
  const resolver = options.resolver ?? systemResolver;
  const agent = new Agent({ connect: { lookup: guardedLookup(resolver, options.policy) } });
  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    checkEndpointUrl(url, options.policy);
    // undici's fetch is the engine of Node's global fetch; the types differ only nominally.
    const response = await undiciFetch(url, {
      ...(init as Parameters<typeof undiciFetch>[1]),
      redirect: 'manual',
      dispatcher: agent,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new EndpointBlockedError('redirect');
    }
    return response;
  };
  const close = (): Promise<void> => agent.close();
  return Object.assign(guarded, { close });
}

/** The EndpointBlockedError somewhere in an error's `cause` chain (SDKs wrap fetch failures). */
export function endpointBlockOf(err: unknown): EndpointBlockedError | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current instanceof EndpointBlockedError) return current;
    current = current.cause;
  }
  return null;
}
