import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

/** About the app itself: its version and the studio links it opens. */
export const appCommands = {
  version(): Promise<string> {
    return getVersion();
  },
  /** Opens a studio page in the default browser (tauri-plugin-opener, `opener:default`). */
  async openUrl(url: string): Promise<void> {
    await invoke("plugin:opener|open_url", { url });
  },
};
