import { useAppUpdates } from "../../shared/useAppUpdates";
import { useLocale } from "../../shared/useLocale";
import { UpdateSectionNotice } from "../settings/UpdateSectionNotice";
import "../settings/UpdateSection.css";

export function UpdateNotice() {
  const model = useAppUpdates();
  const { t } = useLocale();
  return <UpdateSectionNotice {...model} t={t} />;
}
