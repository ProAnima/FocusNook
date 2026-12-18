import { ShieldCheck } from "lucide-react";
import { commands } from "../../shared/commands";
import { useLocale } from "../../shared/useLocale";
import { useBrandText } from "../../shared/useBrandText";
import { DataExportRow } from "./DataExportRow";
import { ServerAccountDeletion } from "./ServerAccountDeletion";

/**
 * Privacy (brand rules set-order, set-data, stat-updates): what FocusNook
 * sends and the policy, then the person's own data - its export and, with a
 * sync account, the account's deletion. FocusNook has no usage statistics,
 * so there is no switch to show.
 */
export function PrivacySection() {
  const { t } = useLocale();
  const b = useBrandText();
  return (
    <>
      <section className="pa-section">
        <div className="pa-group">
          <div className="pa-row privacy-row">
            <ShieldCheck size={16} aria-hidden="true" />
            <span className="pa-row-text"><span>{t("privacy.statistics")}</span></span>
          </div>
          <div className="pa-row privacy-row">
            <span className="privacy-row-spacer" aria-hidden="true" />
            <span className="pa-row-text"><span>{t("privacy.updates")}</span></span>
          </div>
          <div className="pa-row settings-row-wrap">
            <span className="pa-row-text"><b>{b("about.privacy")}</b></span>
            <button
              className="pa-btn pa-btn--secondary"
              type="button"
              onClick={() => void commands.legal.openPrivacy().catch(() => {})}
            >
              {t("settings.syncServerPrivacyOpen")}
            </button>
          </div>
        </div>
      </section>
      <section className="pa-section">
        <div className="pa-group">
          <DataExportRow />
          <ServerAccountDeletion />
        </div>
      </section>
    </>
  );
}
