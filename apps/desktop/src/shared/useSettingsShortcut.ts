import { useEffect, useRef } from "react";

/** Brand rule set-shortcut: Ctrl+, (Cmd+, on a Mac) opens the settings. */
export function isSettingsShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">): boolean {
  return event.key === "," && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && !event.isComposing;
}

/** Calls `onOpen` when the settings shortcut is pressed anywhere in the window. */
export function useSettingsShortcut(onOpen: () => void): void {
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isSettingsShortcut(event)) return;
      event.preventDefault();
      latest.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
