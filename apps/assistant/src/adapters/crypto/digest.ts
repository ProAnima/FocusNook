// SHA-256 for approval payload hashes (ADR 0007): lowercase hex of the UTF-8 bytes.
import { createHash } from 'node:crypto';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
