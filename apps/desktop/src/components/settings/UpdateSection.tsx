import type { UpdatesModel } from "../../shared/useUpdates";
import type { UpdateSnapshot } from "../../shared/commands/updates";
import type { UpdateKey, UpdateTranslate } from "./UpdateSection.types";
import "./UpdateSection.css";

function statusKey(snapshot: UpdateSnapshot): UpdateKey {
  const error = snapshot.error;
  if (error === "not_configured") return "updates.unconfigured";
  if (error === "unsupported") return "updates.unavailable";
  if (error === "cancelled") return "updates.cancelled";
  if (error && ["invalid_manifest", "invalid_signature", "expired", "too_large", "integrity"].includes(error)) return "updates.unsafe";
  if (error) return "updates.failed";
  switch (snapshot.phase) {
    case "checking": return "updates.checking";
    case "downloading": return "updates.downloading";
    case "ready": return "updates.ready";
    case "installing": return "updates.installing";
    case "available": return "updates.available";
    default: return snapshot.lastChecked ? "updates.current" : "updates.description";
  }
}

export type UpdateSectionProps = {
  updates: UpdatesModel;
  t: UpdateTranslate;
  /** Save all drafts durably, or return false without closing the app. */
  prepareForInstall: () => Promise<boolean>;
};

const SECONDARY = "pa-btn pa-btn--secondary";

export function UpdateSection({ updates, t, prepareForInstall }: UpdateSectionProps) {
  const { snapshot: state, actionError } = updates;
  const working = ["checking", "downloading", "installing"].includes(state.phase);
  const kind = state.offer?.kind;
  return (
    <section className="pa-group update-section" aria-label={t("updates.title")}>
      <p className="update-section-status" role="status" aria-live="polite">
        {/* A long process: the brand core dot pulses next to the word, not a spinner. */}
        {working && <i className="pa-core pa-core--pulse update-section-core" aria-hidden="true" />}
        {t(statusKey(state))}{state.offer && ` · ${state.offer.version}`}
      </p>
      {state.phase === "downloading" && state.offer && <progress aria-label={t("updates.progress")} max={state.offer.size} value={state.received} />}
      {kind === "manual" && <p className="update-section-help">{t("updates.manualHelp")}</p>}
      {kind === "store" && <p className="update-section-help">{t("updates.storeHelp")}</p>}
      {actionError && <p className="update-section-error" role="alert">{t(actionError === "drafts" ? "updates.drafts" : "updates.failed")}</p>}
      <div className="update-section-actions">
        <button className={SECONDARY} type="button" onClick={() => void updates.check()} disabled={working}>{t("updates.check")}</button>
        {state.phase === "downloading" && <button className={SECONDARY} type="button" onClick={updates.cancel}>{t("updates.cancel")}</button>}
        {state.phase === "error" && kind === "windows" && <button className={SECONDARY} type="button" onClick={() => void updates.download()}>{t("updates.retry")}</button>}
        {state.phase === "ready" && <button className="pa-btn pa-btn--primary" type="button" onClick={() => void updates.install(prepareForInstall)}>{t("updates.install")}</button>}
        {state.offer && kind !== "windows" && !working && <button className={SECONDARY} type="button" onClick={() => void updates.openDownload()}>{t(kind === "store" ? "updates.openStore" : "updates.openManual")}</button>}
      </div>
    </section>
  );
}
