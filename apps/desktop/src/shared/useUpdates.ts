import { useCallback, useEffect, useRef, useState } from "react";
import { commands } from "./commands";
import type { UpdateSnapshot } from "./commands/updates";

const updates = commands.updates;

const INITIAL: UpdateSnapshot = { phase: "idle", offer: null, received: 0, error: null, lastChecked: null };
let launchCheckStarted = false;

/** Mount once in the main shell, outside Settings/account gates and alert windows.
 * Network failures stay in this section; never emit a startup error toast.
 */
export function useUpdates() {
  const [snapshot, setSnapshot] = useState(INITIAL);
  const [actionError, setActionError] = useState<"action" | "drafts" | null>(null);
  const aliveRef = useRef(false);
  const busy = useRef(false);
  const accept = useCallback((next: UpdateSnapshot) => {
    if (aliveRef.current) setSnapshot(next);
    return next;
  }, []);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    if (aliveRef.current) setActionError(null);
    let polling = true;
    const timer = window.setInterval(() => {
      void updates.status().then((next) => { if (polling) accept(next); }).catch(() => {});
    }, 500);
    try { await action(); }
    catch { if (aliveRef.current) setActionError("action"); }
    finally { polling = false; busy.current = false; window.clearInterval(timer); }
  }, [accept]);
  const check = useCallback((force = true) => run(async () => {
    const next = accept(await updates.check(force));
    if (next.phase === "available" && next.offer?.kind === "windows") accept(await updates.download());
  }), [accept, run]);
  useUpdateStartup(aliveRef, accept, check);
  const actions = useUpdateActions(run, accept, setActionError);
  return { snapshot, actionError, check, ...actions };
}

function useUpdateStartup(aliveRef: React.RefObject<boolean>, accept: (s: UpdateSnapshot) => UpdateSnapshot,
  check: (force?: boolean) => Promise<void>) {
  useEffect(() => {
    aliveRef.current = true;
    void updates.status().then(accept).catch(() => {});
    const timer = window.setTimeout(() => {
      if (launchCheckStarted) return;
      launchCheckStarted = true;
      void check(false);
    }, 10_000);
    return () => { aliveRef.current = false; window.clearTimeout(timer); };
  }, [accept, aliveRef, check]);
}

function useUpdateActions(run: (fn: () => Promise<unknown>) => Promise<void>,
  accept: (s: UpdateSnapshot) => UpdateSnapshot, setError: (error: "action" | "drafts" | null) => void) {
  return {
    download: useCallback(() => run(async () => { accept(await updates.download()); }), [accept, run]),
    cancel: useCallback(() => { void updates.cancel().catch(() => setError("action")); }, [setError]),
    openDownload: useCallback(() => run(updates.openDownload), [run]),
    // Required callback must save durable drafts or refuse. Nothing restarts on check/download.
    install: useCallback((prepare: () => Promise<boolean>) => run(async () => {
      if (!(await prepare())) { setError("drafts"); return; }
      accept(await updates.install());
    }), [accept, run, setError]),
  };
}

export type UpdatesModel = ReturnType<typeof useUpdates>;
