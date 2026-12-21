import { invoke } from "@tauri-apps/api/core";

/** What `export_user_data` wrote (docs/data-export.md): the folder and how much it holds. */
export interface DataExportSummary {
  path: string;
  tasks: number;
  noteFolders: number;
  notes: number;
  reminders: number;
  audioFiles: number;
  /** Recordings that could not be read; their records carry `audioMissing: true`. */
  audioMissing: number;
}

export const dataExportCommands = {
  /** Writes the active profile's data to a new folder in Downloads (or the data folder). */
  async exportUserData(): Promise<DataExportSummary> {
    return invoke<DataExportSummary>("export_user_data");
  },
};
