import type { TranslationKey } from "../../shared/translations";

// Codes from `AccountSyncError` (server_sync/account_auth.rs); decided by code, never by text.
const SYNC_ERROR_KEYS = {
  wrongPassword: "account.invalidCredentials",
  invalidCredentials: "account.invalidCredentials",
  accountResetRequired: "account.resetRequired",
  rateLimited: "account.rateLimited",
  unavailable: "account.serverUnavailable",
} as const satisfies Record<string, TranslationKey>;

export function syncErrorKey(error: unknown): TranslationKey {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  return typeof code === "string" && code in SYNC_ERROR_KEYS
    ? SYNC_ERROR_KEYS[code as keyof typeof SYNC_ERROR_KEYS]
    : "settings.syncServerAuthError";
}
