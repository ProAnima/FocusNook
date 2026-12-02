import { useRef, useState } from "react";
import { useLocale } from "./useLocale";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "./useUpdateDraftGuard";

function signInErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

const ERROR_KEYS = {
  invalidCredentials: "account.invalidCredentials",
  accountResetRequired: "account.resetRequired",
  unavailable: "account.serverUnavailable",
  rateLimited: "account.rateLimited",
  existingLocalData: "account.existingLocalData",
} as const;

export function useExistingAccountSignIn(onSignIn: (email: string, password: string) => Promise<void>) {
  const { t } = useLocale();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  useUpdateDraftGuard(email.length > 0 || password.length > 0 || busy);

  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await runWithUpdateDraftGuard(() => onSignIn(email.trim(), password));
    } catch (failure) {
      const code = signInErrorCode(failure);
      const key = code && code in ERROR_KEYS ? ERROR_KEYS[code as keyof typeof ERROR_KEYS] : "account.error";
      setError(t(key));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return { email, setEmail, password, setPassword, busy, error, submit };
}
