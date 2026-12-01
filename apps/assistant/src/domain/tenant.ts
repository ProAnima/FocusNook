// Tenant identity. Every read or write of user data is scoped by a TenantId (metric AM5):
// repositories take it as their first argument and PostgreSQL row-level security
// enforces the same scope (migrations/0001_tenants.sql).

export type TenantId = string & { readonly __brand: 'TenantId' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Accepts a UUID in any case; returns null for anything else. */
export function parseTenantId(value: string): TenantId | null {
  const normalized = value.toLowerCase();
  return UUID.test(normalized) ? (normalized as TenantId) : null;
}
