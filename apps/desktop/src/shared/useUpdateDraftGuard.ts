import { useLayoutEffect, useState } from "react";

// Store only blockers, never draft contents. The update provider freezes input
// synchronously before checking this registry and keeps it frozen through install.
const drafts = new Set<symbol>();
let inflight = 0;

export function canInstallUpdate(): boolean {
  return drafts.size === 0 && inflight === 0;
}

export function useUpdateDraftGuard(blocked: boolean): void {
  const [id] = useState(() => Symbol("update-draft"));
  useLayoutEffect(() => {
    if (blocked) drafts.add(id);
    else drafts.delete(id);
  }, [blocked, id]);
  useLayoutEffect(() => () => { drafts.delete(id); }, [id]);
}

/** Independent of component lifetime: unmounting cannot cancel pending work. */
export function beginUpdateDraftWork(): () => void {
  inflight += 1;
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    inflight -= 1;
  };
}

export async function runWithUpdateDraftGuard<T>(task: () => T | Promise<T>): Promise<T> {
  const finish = beginUpdateDraftWork();
  try {
    return await task();
  } finally {
    finish();
  }
}
