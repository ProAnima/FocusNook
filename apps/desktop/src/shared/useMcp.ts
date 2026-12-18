import { useCallback, useEffect, useState } from "react";
import { commands } from "./commands";
import type { McpArea, McpStatus } from "./commands/mcp";
import { useEventSubscription } from "./useEventSubscription";

const AREA_FIELD: Record<McpArea, "allowPlanItems" | "allowNotes" | "allowReminders"> = {
  planItems: "allowPlanItems",
  notes: "allowNotes",
  reminders: "allowReminders",
};

/**
 * Whether this build has the local MCP server, so Settings can list Agents.
 * Asked once; phones never ask (the server is Windows desktop only).
 */
export function useMcpAvailable(isDesktop: boolean): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!isDesktop) return;
    let live = true;
    commands.mcp
      .status()
      .then((status) => live && setAvailable(status.available))
      .catch(() => live && setAvailable(false));
    return () => {
      live = false;
    };
  }, [isDesktop]);
  return available;
}

/** MCP settings: switches flip optimistically and roll back if the command fails. */
export function useMcp() {
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    commands.mcp
      .status()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => refresh(), [refresh]);
  useEventSubscription(commands.mcp.onChanged, refresh);

  const setAllowed = useCallback(async (area: McpArea, allowed: boolean) => {
    const field = AREA_FIELD[area];
    setFailed(false);
    setStatus((prev) => (prev ? { ...prev, [field]: allowed } : prev));
    try {
      setStatus(await commands.mcp.setPermission(area, allowed));
    } catch {
      setStatus((prev) => (prev ? { ...prev, [field]: !allowed } : prev));
      setFailed(true);
    }
  }, []);

  const undo = useCallback(async (seq: number) => {
    setFailed(false);
    try {
      setStatus(await commands.mcp.undo(seq));
    } catch {
      setFailed(true);
    }
  }, []);

  return { status, failed, setAllowed, undo };
}
