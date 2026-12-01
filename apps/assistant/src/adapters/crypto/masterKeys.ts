// The service master keys. Only wrapped tenant data keys are encrypted with them.
// Several keys may be loaded at once during rotation: the active one wraps,
// the others only unwrap until every tenant key has been re-wrapped.
import { KEY_BYTES } from './aead.ts';

export class MasterKeyMissingError extends Error {
  readonly keyId: string;

  constructor(keyId: string) {
    super(`master key ${keyId} is not loaded`);
    this.name = 'MasterKeyMissingError';
    this.keyId = keyId;
  }
}

export type MasterKeyring = {
  readonly activeId: string;
  key(id: string): Uint8Array;
};

export function createKeyring(keys: ReadonlyMap<string, Uint8Array>, activeId: string): MasterKeyring {
  for (const [id, key] of keys) {
    if (key.length !== KEY_BYTES) throw new RangeError(`master key ${id} must be ${KEY_BYTES} bytes`);
  }
  if (!keys.has(activeId)) throw new MasterKeyMissingError(activeId);
  return {
    activeId,
    key(id) {
      const key = keys.get(id);
      if (!key) throw new MasterKeyMissingError(id);
      return key;
    },
  };
}
