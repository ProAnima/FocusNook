import type { UpdateSectionProps } from "./UpdateSection";
import type { UpdateTranslate } from "./UpdateSection.types";

/** Place in the persistent shell. Ordinary offline errors never produce a banner. */
export function UpdateSectionNotice({ updates, t, prepareForInstall }: UpdateSectionProps) {
  const { snapshot } = updates;
  if (snapshot.phase !== "ready" && snapshot.phase !== "available") return null;
  const windows = snapshot.offer?.kind === "windows";
  if (windows && snapshot.phase !== "ready") return null;
  return (
    <aside className="update-section-notice" aria-label={t("updates.title")}>
      <span role="status">{t(windows ? "updates.ready" : "updates.available")} · {snapshot.offer?.version}</span>
      {snapshot.offer?.kind === "manual" && <span>{t("updates.manualHelp")}</span>}
      {updates.actionError && <span role="alert">{t(updates.actionError === "drafts" ? "updates.drafts" : "updates.failed")}</span>}
      <button type="button" onClick={() => windows ? void updates.install(prepareForInstall) : void updates.openDownload()}>
        {t(actionKey(snapshot.offer?.kind))}
      </button>
    </aside>
  );
}

function actionKey(kind: "windows" | "manual" | "store" | undefined): Parameters<UpdateTranslate>[0] {
  if (kind === "windows") return "updates.install";
  return kind === "store" ? "updates.openStore" : "updates.openManual";
}
