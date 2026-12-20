import { useState } from "react";
import { useBrandText } from "../../shared/useBrandText";
import { useLocale } from "../../shared/useLocale";
import { useResetSettings } from "../../shared/useResetSettings";
import { ConfirmDialog } from "./ConfirmDialog";

/** Advanced -> "Сбросить настройки" (brand rule set-data): asks first, keeps the data. */
export function ResetSettingsRow({ isDesktop }: { isDesktop: boolean }) {
  const { t } = useLocale();
  const b = useBrandText();
  const { state, reset } = useResetSettings(isDesktop);
  const [asking, setAsking] = useState(false);

  function confirm() {
    setAsking(false);
    void reset();
  }

  return (
    <div className="pa-row settings-row-wrap">
      <div className="pa-row-text">
        <b>{t("settings.resetTitle")}</b>
        <span>{t("settings.resetHint")}</span>
        {state === "done" && <span className="pa-help" role="status">{t("settings.resetDone")}</span>}
        {state === "failed" && <span className="pa-help pa-help--err" role="alert">{t("settings.resetError")}</span>}
      </div>
      <button className="pa-btn pa-btn--secondary" type="button" disabled={state === "busy"} onClick={() => setAsking(true)}>
        {t("settings.resetOpen")}
      </button>
      {asking && (
        <ConfirmDialog
          title={t("settings.resetQuestion")}
          body={t("settings.resetHint")}
          confirmLabel={b("settings.data.reset")}
          cancelLabel={t("common.cancel")}
          onConfirm={confirm}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
}
