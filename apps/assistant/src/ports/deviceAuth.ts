import type { SecretValue } from '../domain/secret.ts';

/** Who a FocusNook device token belongs to, as the sync server knows it right now. */
export type DeviceIdentity = { readonly syncUserId: string; readonly deviceId: string };

/** The sync server could not answer (down, misconfigured): access is refused, never assumed. */
export class DeviceAuthUnavailableError extends Error {
  readonly reason: 'unreachable' | 'rejected_secret' | 'bad_response';

  constructor(reason: 'unreachable' | 'rejected_secret' | 'bad_response') {
    super(`device auth unavailable: ${reason}`);
    this.name = 'DeviceAuthUnavailableError';
    this.reason = reason;
  }

  get code(): string {
    return `device_auth_${this.reason}`;
  }
}

/** Checks device tokens with the sync server (AS-F4, `POST /internal/v1/devices/introspect`). */
export interface DeviceTokenVerifier {
  /** Null for an unknown, revoked or disabled token. Throws DeviceAuthUnavailableError. */
  introspect(token: SecretValue, signal?: AbortSignal): Promise<DeviceIdentity | null>;
}
