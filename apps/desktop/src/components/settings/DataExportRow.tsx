import { useBrandText } from "../../shared/useBrandText";
import { useDataExport } from "../../shared/useDataExport";
import { useLocale } from "../../shared/useLocale";

/**
 * Privacy -> "Выгрузить мои данные" (brand rule set-data): a JSON file with
 * tasks, notes, folders and reminders plus the voice recordings, in a new
 * folder whose path is shown afterwards, like the diagnostics export.
 */
export function DataExportRow() {
  const { t } = useLocale();
  const b = useBrandText();
  const { state, run } = useDataExport();
  const busy = state.phase === "busy";

  return (
    <div className="pa-row settings-row-wrap">
      <div className="pa-row-text">
        <b>{t("privacy.myData")}</b>
        <span>{t("privacy.exportHint")}</span>
        {state.phase === "done" && (
          <span className="settings-path" role="status">{t("settings.diagnosticsSaved")}: {state.summary.path}</span>
        )}
        {state.phase === "done" && state.summary.audioMissing > 0 && (
          <span className="pa-help pa-help--warn" role="alert">
            {t("privacy.exportAudioMissing").replace("{count}", String(state.summary.audioMissing))}
          </span>
        )}
        {state.phase === "failed" && <span className="pa-help pa-help--err" role="alert">{t("privacy.exportError")}</span>}
      </div>
      <button className="pa-btn pa-btn--secondary" type="button" disabled={busy} aria-busy={busy} onClick={() => void run()}>
        {busy ? t("privacy.exporting") : b("settings.data.export")}
      </button>
    </div>
  );
}
