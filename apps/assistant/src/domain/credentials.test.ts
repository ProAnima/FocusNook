import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  CredentialInputError,
  parseCredentialInput,
  parseModelName,
  parseModelPurpose,
  SecretValue,
  secretHint,
} from './credentials.ts';

const KEY = 'sk-ant-api03-fixture-0123456789abcdef';

function fieldOf(run: () => unknown): string {
  try {
    run();
  } catch (err) {
    if (err instanceof CredentialInputError) return err.field;
    throw err;
  }
  throw new Error('expected a CredentialInputError');
}

describe('SecretValue', () => {
  it('prints [secret] everywhere except reveal()', () => {
    const secret = new SecretValue(KEY);
    const printed = [JSON.stringify({ secret }), String(secret), inspect({ nested: { secret } })];
    for (const text of printed) expect(text).not.toContain(KEY);
    expect(secret.reveal()).toBe(KEY);
  });

  it('the hint keeps the last four characters of a long key only', () => {
    expect(secretHint(new SecretValue(KEY))).toBe('…cdef');
    expect(secretHint(new SecretValue('short-key'))).toBe('');
  });
});

describe('parseCredentialInput', () => {
  it('accepts a fixed-endpoint provider without a base URL', () => {
    const input = parseCredentialInput({ kind: 'anthropic', apiKey: `  ${KEY}  ` });
    expect(input).toMatchObject({ kind: 'anthropic', baseUrl: null });
    expect(input.apiKey.reveal()).toBe(KEY);
  });

  it('requires an https base URL for openai_compatible and normalizes the trailing slash', () => {
    const input = parseCredentialInput({ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'https://openrouter.ai/api/v1/' });
    expect(input.baseUrl).toBe('https://openrouter.ai/api/v1');
  });

  it.each([
    [{ kind: 'gemini', apiKey: KEY }, 'kind'],
    [{ kind: 'openai', apiKey: '' }, 'apiKey'],
    [{ kind: 'openai', apiKey: 'sk key with spaces' }, 'apiKey'],
    [{ kind: 'openai', apiKey: 'sk\r\nX-Injected: 1' }, 'apiKey'],
    [{ kind: 'openai', apiKey: 42 }, 'apiKey'],
    [{ kind: 'openai', apiKey: KEY, baseUrl: 'https://proxy.example.com/v1' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'http://openrouter.ai/api/v1' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'https://user:pass@example.com/v1' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'https://example.com/v1?key=sk-123' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'https://example.com/v1#x' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'file:///etc/passwd' }, 'baseUrl'],
    [{ kind: 'openai_compatible', apiKey: KEY, baseUrl: 'not a url' }, 'baseUrl'],
  ])('%o → invalid %s', (raw, field) => {
    expect(fieldOf(() => parseCredentialInput(raw))).toBe(field);
  });

  it('the error names the field, never the value', () => {
    expect.assertions(2);
    try {
      parseCredentialInput({ kind: 'openai', apiKey: `${KEY} trailing` });
    } catch (err) {
      expect(JSON.stringify({ message: (err as Error).message, err })).not.toContain(KEY);
      expect((err as CredentialInputError).code).toBe('invalid_apiKey');
    }
  });
});

describe('model profile input', () => {
  it('accepts provider model ids and the three purposes', () => {
    for (const model of ['gpt-5.1', 'openai/gpt-5.1', 'llama3.1:8b', 'claude-opus-5-5']) expect(parseModelName(model)).toBe(model);
    expect(parseModelName('two words')).toBeNull();
    expect(parseModelName('')).toBeNull();
    expect(parseModelPurpose('voice')).toBe('voice');
    expect(parseModelPurpose('admin')).toBeNull();
  });
});
