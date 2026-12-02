export type UpdateKey = "updates.title" | "updates.description" | "updates.check" | "updates.checking"
  | "updates.current" | "updates.available" | "updates.downloading" | "updates.ready"
  | "updates.install" | "updates.installing" | "updates.retry" | "updates.cancel"
  | "updates.openManual" | "updates.openStore" | "updates.manualHelp" | "updates.storeHelp"
  | "updates.unconfigured" | "updates.unavailable" | "updates.failed" | "updates.unsafe"
  | "updates.cancelled" | "updates.drafts" | "updates.progress";
export type UpdateTranslate = (key: UpdateKey) => string;
