// The user's own model providers (BYO, ADR 0004/0009): what a credential is, what input
// is acceptable, and how a key is shown back (a hint, never the key).

export const PROVIDER_KINDS = ['anthropic', 'openai', 'openai_compatible'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

/** chat — the main model; voice — a fast one; triage — a cheap one for sorting inbound. */
export const MODEL_PURPOSES = ['chat', 'voice', 'triage'] as const;
export type ModelPurpose = (typeof MODEL_PURPOSES)[number];

const INSPECT = Symbol.for('nodejs.util.inspect.custom');
const REDACTED = '[secret]';

/**
 * A key that cannot leak by accident: JSON, string conversion and console/log inspection
 * all print `[secret]`. Only `reveal()` returns the value, at the call to the provider.
 */
export class SecretValue {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [INSPECT](): string {
    return REDACTED;
  }
}

/** What the user may see of a stored key: its last four characters, if it is long enough to spare them. */
export function secretHint(secret: SecretValue): string {
  const value = secret.reveal();
  return value.length >= 16 ? `…${value.slice(-4)}` : '';
}

export type CredentialInput = {
  readonly kind: ProviderKind;
  readonly apiKey: SecretValue;
  /** Only for `openai_compatible`: the API base, e.g. `https://openrouter.ai/api/v1`. */
  readonly baseUrl: string | null;
};

export const CREDENTIAL_FIELDS = ['kind', 'apiKey', 'baseUrl'] as const;
export type CredentialField = (typeof CREDENTIAL_FIELDS)[number];

/** Names the field, never its value: the value may be the key. */
export class CredentialInputError extends Error {
  readonly field: CredentialField;

  constructor(field: CredentialField) {
    super(`invalid credential field: ${field}`);
    this.name = 'CredentialInputError';
    this.field = field;
  }

  get code(): string {
    return `invalid_${this.field}`;
  }
}

// Printable ASCII without spaces: keys go into an HTTP header.
const KEY = /^[\x21-\x7e]{1,512}$/;

function parseKind(value: unknown): ProviderKind {
  const kind = PROVIDER_KINDS.find((candidate) => candidate === value);
  if (!kind) throw new CredentialInputError('kind');
  return kind;
}

/**
 * The URL rules a value can be checked against without the network: https, no
 * credentials, query or fragment. Private addresses and DNS are the SSRF guard's job,
 * at every request (src/adapters/net/guardedFetch.ts).
 */
function parseBaseUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) throw new CredentialInputError('baseUrl');
  const url = new URL(value);
  const clean = url.protocol === 'https:' && url.username === '' && url.password === '' && url.search === '' && url.hash === '';
  if (!clean || url.hostname === '') throw new CredentialInputError('baseUrl');
  return url.toString().replace(/\/+$/, '');
}

export function parseCredentialInput(raw: { kind: unknown; apiKey: unknown; baseUrl?: unknown }): CredentialInput {
  const kind = parseKind(raw.kind);
  if (typeof raw.apiKey !== 'string' || !KEY.test(raw.apiKey.trim())) throw new CredentialInputError('apiKey');
  const apiKey = new SecretValue(raw.apiKey.trim());
  if (kind !== 'openai_compatible') {
    if (raw.baseUrl !== undefined && raw.baseUrl !== null) throw new CredentialInputError('baseUrl');
    return { kind, apiKey, baseUrl: null };
  }
  return { kind, apiKey, baseUrl: parseBaseUrl(raw.baseUrl) };
}

const MODEL = /^[\x21-\x7e]{1,200}$/;

/** Model ids differ by provider (`gpt-5.1`, `openai/gpt-5.1`, `llama3.1:8b`): printable, no spaces. */
export function parseModelName(value: unknown): string | null {
  return typeof value === 'string' && MODEL.test(value) ? value : null;
}

export function parseModelPurpose(value: unknown): ModelPurpose | null {
  return MODEL_PURPOSES.find((purpose) => purpose === value) ?? null;
}
