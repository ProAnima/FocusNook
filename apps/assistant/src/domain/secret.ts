// A value that must never be printed: provider keys, device tokens.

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
