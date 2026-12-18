import { invoke } from "@tauri-apps/api/core";
import { safeListen } from "./safeListen";

/** Local MCP server for external agents (ADR 0017). */
export type McpArea = "planItems" | "notes" | "reminders";

export interface McpJournalEntry {
  seq: number;
  kind: "plan_item" | "note" | "reminder";
  entityId: string;
  /** Name the agent reported about itself: untrusted, shown as a label only. */
  client: string;
  createdAtMillis: number;
  undone: boolean;
  /** Current title of the added record; null once it is gone. */
  title: string | null;
}

export interface McpStatus {
  /** False in builds without the `mcp` feature: Settings then show nothing. */
  available: boolean;
  allowPlanItems: boolean;
  allowNotes: boolean;
  allowReminders: boolean;
  bridgePath: string | null;
  journal: McpJournalEntry[];
}

export const mcpCommands = {
  /** An agent added something, or an addition was undone. */
  onChanged(handler: () => void) {
    return safeListen("mcp-changed", handler);
  },
  async status(): Promise<McpStatus> {
    return invoke<McpStatus>("mcp_status");
  },
  async setPermission(area: McpArea, allowed: boolean): Promise<McpStatus> {
    return invoke<McpStatus>("mcp_set_permission", { area, allowed });
  },
  async undo(seq: number): Promise<McpStatus> {
    return invoke<McpStatus>("mcp_undo", { seq });
  },
};
