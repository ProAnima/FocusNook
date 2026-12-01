import { describe, expect, it } from 'vitest';
import { DecryptionError, generateKey, open, seal } from './aead.ts';
import { createKeyring, MasterKeyMissingError } from './masterKeys.ts';

const text = (value: string) => Buffer.from(value, 'utf8');

describe('aead', () => {
  it('round-trips with the same key and associated data', () => {
    const key = generateKey();
    const sealed = seal(key, text('перенеси встречу'), 'ctx');
    expect(Buffer.from(open(key, sealed, 'ctx')).toString('utf8')).toBe('перенеси встречу');
  });

  it('uses a fresh nonce every time', () => {
    const key = generateKey();
    const a = Buffer.from(seal(key, text('same'), 'ctx'));
    const b = Buffer.from(seal(key, text('same'), 'ctx'));
    expect(a.equals(b)).toBe(false);
    expect(a.subarray(0, 12).equals(b.subarray(0, 12))).toBe(false);
  });

  it('refuses another key, other associated data and tampered bytes', () => {
    const key = generateKey();
    const sealed = Buffer.from(seal(key, text('secret'), 'tenant-a'));
    expect(() => open(generateKey(), sealed, 'tenant-a')).toThrow(DecryptionError);
    expect(() => open(key, sealed, 'tenant-b')).toThrow(DecryptionError);
    const tampered = Buffer.from(sealed);
    tampered[14] = (tampered[14] ?? 0) ^ 1;
    expect(() => open(key, tampered, 'tenant-a')).toThrow(DecryptionError);
    expect(() => open(key, sealed.subarray(0, 10), 'tenant-a')).toThrow(DecryptionError);
  });
});

describe('createKeyring', () => {
  it('requires the active key to be loaded and keys to be 32 bytes', () => {
    expect(() => createKeyring(new Map([['a', generateKey()]]), 'b')).toThrow(MasterKeyMissingError);
    expect(() => createKeyring(new Map([['a', new Uint8Array(16)]]), 'a')).toThrow(RangeError);
    const keyring = createKeyring(new Map([['a', generateKey()]]), 'a');
    expect(() => keyring.key('old')).toThrow(MasterKeyMissingError);
  });
});
