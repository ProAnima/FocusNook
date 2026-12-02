import { useCallback, useRef, type ReactNode } from "react";
import { UpdateContext } from "../../shared/update-context";
import { useUpdates } from "../../shared/useUpdates";
import { canInstallUpdate } from "../../shared/useUpdateDraftGuard";

/** The synchronous input lock covers the IPC gap before the process exits. */
export function UpdateProvider({ children }: { children: ReactNode }) {
  const updates = useUpdates();
  const locked = useRef(false);
  const install = useCallback(async (prepare: () => Promise<boolean>) => {
    if (locked.current) return;
    locked.current = true;
    const unlock = freezeInput();
    try { await updates.install(prepare); }
    finally { locked.current = false; unlock(); }
  }, [updates]);
  const prepareForInstall = useCallback(async () => canInstallUpdate(), []);
  return (
    <UpdateContext.Provider value={{ updates: { ...updates, install }, prepareForInstall }}>
      {children}
    </UpdateContext.Provider>
  );
}

function freezeInput() {
  const root = document.documentElement;
  const wasInert = root.hasAttribute("inert");
  root.setAttribute("inert", "");
  const events = ["click", "keydown", "beforeinput", "submit"] as const;
  function block(event: Event) { event.preventDefault(); event.stopImmediatePropagation(); }
  events.forEach((event) => window.addEventListener(event, block, true));
  return () => {
    events.forEach((event) => window.removeEventListener(event, block, true));
    if (!wasInert) root.removeAttribute("inert");
  };
}
