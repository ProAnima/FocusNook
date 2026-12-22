import { useBrandText } from "../../shared/useBrandText";
import { useLocale } from "../../shared/useLocale";
import { useTour } from "../../shared/useTour";

/** General -> "Показать тур" (brand rule set-first-run): works always, also after it was done. */
export function TourRow() {
  const { t } = useLocale();
  const b = useBrandText();
  const { start } = useTour();
  return (
    <div className="pa-row settings-row-wrap">
      <div className="pa-row-text">
        <b>{t("settings.tourTitle")}</b>
        <span>{t("settings.tourHint")}</span>
      </div>
      <button className="pa-btn pa-btn--secondary" type="button" onClick={start}>
        {b("tour.start")}
      </button>
    </div>
  );
}
