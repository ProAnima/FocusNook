// Encryption of user-content columns with the tenant's data key.
// Layout: format (1 byte, = 1) | data key version (uint32 BE) | AES-GCM sealed bytes.
// The associated data names the tenant, the column and the key version.
import type { TenantId } from '../../../domain/tenant.ts';
import { DecryptionError, open, seal } from '../../crypto/aead.ts';
import type { SqlClient } from './database.ts';
import type { TenantKeys } from './tenantKeys.ts';

const FORMAT = 1;
const HEADER_BYTES = 5;

function fieldAad(tenantId: TenantId, column: string, version: number): string {
  return `focusnook-assistant/field/v1|${tenantId}|${column}|${version}`;
}

export class FieldCipher {
  readonly #keys: TenantKeys;

  constructor(keys: TenantKeys) {
    this.#keys = keys;
  }

  /** `column` is `table.column`, e.g. `audit_log.details`. */
  async seal(client: SqlClient, tenantId: TenantId, column: string, plaintext: string): Promise<Uint8Array> {
    const { version, key } = await this.#keys.current(client, tenantId);
    const header = Buffer.alloc(HEADER_BYTES);
    header.writeUInt8(FORMAT, 0);
    header.writeUInt32BE(version, 1);
    const body = seal(key, Buffer.from(plaintext, 'utf8'), fieldAad(tenantId, column, version));
    return Buffer.concat([header, body]);
  }

  async open(client: SqlClient, tenantId: TenantId, column: string, sealed: Uint8Array): Promise<string> {
    const bytes = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength);
    if (bytes.length < HEADER_BYTES || bytes.readUInt8(0) !== FORMAT) throw new DecryptionError();
    const version = bytes.readUInt32BE(1);
    const { key } = await this.#keys.version(client, tenantId, version);
    const plaintext = open(key, bytes.subarray(HEADER_BYTES), fieldAad(tenantId, column, version));
    return Buffer.from(plaintext).toString('utf8');
  }
}
