import { AlertCircle, RefreshCw } from "lucide-react";
import { useLocale } from "../shared/useLocale";

export function AccountStartupError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLocale();
  return (
    <div className="account-gate">
      <div className="account-card">
        <div className="account-mark"><AlertCircle size={22} /></div>
        <h1>{t("account.welcome")}</h1>
        <p role="alert">{t("account.loadError")}</p>
        <button className="account-primary" type="button" onClick={onRetry}>
          <RefreshCw size={16} />{t("common.retry")}
        </button>
      </div>
    </div>
  );
}
