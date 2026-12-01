import { describe, expect, it } from 'vitest';
import { parseTenantId } from './tenant.ts';

describe('parseTenantId', () => {
  it('accepts a UUID and normalizes case', () => {
    expect(parseTenantId('0F8E5A6C-1B2D-4C3E-8F9A-0B1C2D3E4F5A')).toBe('0f8e5a6c-1b2d-4c3e-8f9a-0b1c2d3e4f5a');
  });

  it('rejects anything else', () => {
    expect(parseTenantId('')).toBeNull();
    expect(parseTenantId('tenant-a')).toBeNull();
    expect(parseTenantId("0f8e5a6c-1b2d-4c3e-8f9a-0b1c2d3e4f5a' OR 1=1")).toBeNull();
  });
});
