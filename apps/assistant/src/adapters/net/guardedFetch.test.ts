// AS-C2 acceptance: the SSRF guard refuses private networks, redirects and DNS rebinding.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isNonPublicAddress } from './addressPolicy.ts';
import {
  createGuardedFetch,
  endpointBlockOf,
  OPERATOR_ENDPOINT,
  preflightEndpoint,
  USER_ENDPOINT,
  type EndpointBlockReason,
  type Resolver,
} from './guardedFetch.ts';

const PUBLIC = '93.184.215.14';

function resolverOf(...answers: (readonly string[])[]): Resolver & { calls: number } {
  const resolver = Object.assign(
    (hostname: string) => {
      void hostname;
      const answer = answers[Math.min(resolver.calls, answers.length - 1)] ?? [];
      resolver.calls += 1;
      return Promise.resolve(answer.map((address) => ({ address, family: address.includes(':') ? (6 as const) : (4 as const) })));
    },
    { calls: 0 },
  );
  return resolver;
}

async function blockReason(run: Promise<unknown>): Promise<EndpointBlockReason> {
  try {
    await run;
  } catch (err) {
    const blocked = endpointBlockOf(err);
    if (blocked) return blocked.reason;
    throw err;
  }
  throw new Error('expected the endpoint to be blocked');
}

describe('address policy', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.1',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1',
    '::ffff:169.254.169.254', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:4136:e378::1', '2001:db8::1', '[::1]',
    'not-an-ip',
  ])('refuses %s', (address) => {
    expect(isNonPublicAddress(address)).toBe(true);
  });

  it.each(['93.184.215.14', '1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '[2a00:1450:4010::8a]'])(
    'allows public %s',
    (address) => {
      expect(isNonPublicAddress(address)).toBe(false);
    },
  );
});

describe('endpoint URL checks (user endpoints)', () => {
  const guarded = createGuardedFetch({ policy: USER_ENDPOINT, resolver: resolverOf([PUBLIC]) });
  afterAll(() => guarded.close());

  it.each([
    ['http://llm.example.com/v1/models', 'scheme'],
    ['ftp://llm.example.com/', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['https://user:pass@llm.example.com/v1', 'credentials_in_url'],
    ['https://127.0.0.1/v1', 'private_address'],
    ['https://0x7f.1/v1', 'private_address'],
    ['https://2130706433/v1', 'private_address'],
    ['https://[::1]/v1', 'private_address'],
    ['https://[::ffff:169.254.169.254]/latest/meta-data', 'private_address'],
    ['https://169.254.169.254/latest/meta-data', 'private_address'],
  ] as const)('%s → %s', async (url, reason) => {
    expect(await blockReason(guarded(url))).toBe(reason);
  });
});

describe('DNS checks (user endpoints)', () => {
  it('refuses a name that resolves to a private address', async () => {
    const guarded = createGuardedFetch({ policy: USER_ENDPOINT, resolver: resolverOf(['10.0.0.5']) });
    expect(await blockReason(guarded('https://intranet.example.com/v1/models'))).toBe('private_address');
    await guarded.close();
  });

  it('refuses when any of the resolved addresses is private', async () => {
    const guarded = createGuardedFetch({ policy: USER_ENDPOINT, resolver: resolverOf([PUBLIC, '::1']) });
    expect(await blockReason(guarded('https://mixed.example.com/v1/models'))).toBe('private_address');
    await guarded.close();
  });

  it('refuses an unresolvable name', async () => {
    const guarded = createGuardedFetch({ policy: USER_ENDPOINT, resolver: resolverOf([]) });
    expect(await blockReason(guarded('https://nowhere.example.com/v1'))).toBe('unresolvable');
    await guarded.close();
  });

  it('DNS rebinding: public when saved, loopback when called — the call is refused', async () => {
    const resolver = resolverOf([PUBLIC], ['127.0.0.1']);
    const options = { policy: USER_ENDPOINT, resolver };
    await preflightEndpoint(new URL('https://rebind.example.com/v1'), options);
    const guarded = createGuardedFetch(options);
    expect(await blockReason(guarded('https://rebind.example.com/v1/models'))).toBe('private_address');
    expect(resolver.calls).toBe(2);
    await guarded.close();
  });

  it('localhost through the system resolver is refused', async () => {
    const guarded = createGuardedFetch({ policy: USER_ENDPOINT });
    expect(await blockReason(guarded('https://localhost/v1'))).toBe('private_address');
    await guarded.close();
  });

  it('preflight answers before any request', async () => {
    const options = { policy: USER_ENDPOINT, resolver: resolverOf(['192.168.0.10']) };
    expect(await blockReason(preflightEndpoint(new URL('https://router.example.com/'), options))).toBe('private_address');
    await expect(preflightEndpoint(new URL('https://api.example.com/'), { ...options, resolver: resolverOf([PUBLIC]) })).resolves.toBeUndefined();
  });
});

describe('connections (operator policy, local server)', () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('connects to exactly the address the guarded lookup returned', async () => {
    const resolver = resolverOf(['127.0.0.1']);
    const guarded = createGuardedFetch({ policy: OPERATOR_ENDPOINT, resolver });
    const response = await guarded(`http://speech.internal.test:${port}/v1/models`);
    expect(await response.json()).toEqual({ ok: true });
    expect(resolver.calls).toBe(1);
    await guarded.close();
  });

  it('never follows a redirect', async () => {
    const guarded = createGuardedFetch({ policy: OPERATOR_ENDPOINT, resolver: resolverOf(['127.0.0.1']) });
    expect(await blockReason(guarded(`http://speech.internal.test:${port}/redirect`))).toBe('redirect');
    await guarded.close();
  });

  it('the same server is refused under the user policy', async () => {
    const guarded = createGuardedFetch({ policy: { ...USER_ENDPOINT, allowHttp: true }, resolver: resolverOf(['127.0.0.1']) });
    expect(await blockReason(guarded(`http://speech.internal.test:${port}/v1/models`))).toBe('private_address');
    await guarded.close();
  });
});
