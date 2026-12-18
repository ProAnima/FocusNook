// Events for all devices of an account (GET /v1/events): an approval decided on the
// phone closes the card on the laptop. In-process: one assistant process per server
// (ADR 0009). Several processes would need PostgreSQL LISTEN/NOTIFY behind this API.
import type { DeviceEvent } from '../contracts/assistantApi.ts';
import type { TenantId } from '../domain/tenant.ts';

export type DeviceEventListener = (event: DeviceEvent) => void;

export class DeviceEventBus {
  readonly #listeners = new Map<TenantId, Set<DeviceEventListener>>();

  /** Returns the unsubscribe function. */
  subscribe(tenantId: TenantId, listener: DeviceEventListener): () => void {
    const set = this.#listeners.get(tenantId) ?? new Set();
    set.add(listener);
    this.#listeners.set(tenantId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.#listeners.delete(tenantId);
    };
  }

  /** A failing listener (a closed stream) never stops the others. */
  publish(tenantId: TenantId, event: DeviceEvent): void {
    for (const listener of this.#listeners.get(tenantId) ?? []) {
      try {
        listener(event);
      } catch {
        // The stream's own close handler unsubscribes it.
      }
    }
  }

  listenerCount(tenantId: TenantId): number {
    return this.#listeners.get(tenantId)?.size ?? 0;
  }
}
