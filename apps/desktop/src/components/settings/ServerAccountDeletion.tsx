import { useCallback, useEffect, useState } from "react";
import { commands } from "../../shared/commands";
import { useLocale } from "../../shared/useLocale";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "../../shared/useUpdateDraftGuard";

type Props = { refreshKey?: number; onConnectionChange?: () => void };

/**
 * Deleting the sync account and its server data (brand rule set-data: under
 * Privacy). Shown only while an account is connected; the password is the
 * confirmation.
 */
export function ServerAccountDeletion({ refreshKey = 0, onConnectionChange }: Props) {
  const { t } = useLocale();
  const [available, setAvailable] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useUpdateDraftGuard(password.length > 0 || busy);

  const refresh = useCallback(() => {
    commands.serverSync.status()
      .then((status) => setAvailable(status.connected && status.accountUserId !== null))
      .catch(() => setAvailable(false));
  }, []);

  useEffect(() => {
    refresh();
    let unlisten = () => {};
    void commands.serverSync.onCompleted(refresh).then((cleanup) => { unlisten = cleanup; });
    return () => unlisten();
  }, [refresh, refreshKey]);

  async function deleteAccount() {
    setBusy(true);
    setError(false);
    try {
      await runWithUpdateDraftGuard(() => commands.serverSync.deleteAccount(password));
      setAvailable(false);
      setPassword("");
      onConnectionChange?.();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  if (!available) return null;
  return (
    <details className="pa-row server-sync-advanced privacy-delete">
      <summary>{t("settings.syncServerDelete")}</summary>
      <div className="server-account-delete">
        <p className="settings-hint">{t("settings.syncServerDeleteHint")}</p>
        <input className="server-sync-input" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={t("settings.syncServerPassword")} autoComplete="current-password" type="password" />
        <button className="danger-button" type="button" onClick={() => void deleteAccount()} disabled={busy || !password}>
          {busy ? t("settings.syncServerDeleting") : t("settings.syncServerDeleteConfirm")}
        </button>
        {error && <p className="note-error">{t("settings.syncServerDeleteError")}</p>}
      </div>
    </details>
  );
}
