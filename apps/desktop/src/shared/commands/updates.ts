import { invoke } from "@tauri-apps/api/core";

export type UpdateError = "not_configured" | "unsupported" | "busy" | "network"
  | "invalid_manifest" | "invalid_signature" | "expired" | "too_large" | "integrity"
  | "storage" | "cancelled" | "not_ready" | "install";
export type UpdateKind = "windows" | "manual" | "store";
export type UpdatePhase = "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "error";
export type UpdateSnapshot = {
  phase: UpdatePhase;
  offer: { version: string; size: number; kind: UpdateKind } | null;
  received: number;
  error: UpdateError | null;
  lastChecked: number | null;
};

export const updatesCommands = {
  status: () => invoke<UpdateSnapshot>("update_status"),
  check: (force = false) => invoke<UpdateSnapshot>("check_for_updates", { force }),
  download: () => invoke<UpdateSnapshot>("download_update"),
  cancel: () => invoke<void>("cancel_update_download"),
  install: () => invoke<UpdateSnapshot>("install_update"),
  openDownload: () => invoke<void>("open_update_download"),
};
