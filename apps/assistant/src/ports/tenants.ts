import type { TenantId } from '../domain/tenant.ts';

export type Tenant = {
  readonly id: TenantId;
  /** The FocusNook account (sync server user id) this tenant belongs to. */
  readonly syncUserId: string;
  readonly createdAt: Date;
};

export interface TenantDirectory {
  /** Returns the tenant of the account, creating it and its data key on first use. */
  ensure(syncUserId: string): Promise<Tenant>;
  findBySyncUserId(syncUserId: string): Promise<Tenant | null>;
}
