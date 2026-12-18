import { useCallback, useState } from "react";

/**
 * Closing a window that holds typed input (ProAnima Brand `dlg-keep`). The cross and Esc call
 * `requestClose`: with nothing typed the window closes at once, otherwise `asking` turns on and the
 * window shows `UnsavedQuestion`, whose answers are `keep` and `discard`. The window's own Cancel
 * button is an explicit no and calls `close` directly, without asking.
 */
export function useUnsavedClose(dirty: boolean, close: () => void) {
  const [asking, setAsking] = useState(false);
  const requestClose = useCallback(() => {
    if (dirty) setAsking(true);
    else close();
  }, [dirty, close]);
  const keep = useCallback(() => setAsking(false), []);
  const discard = useCallback(() => {
    setAsking(false);
    close();
  }, [close]);
  return { asking, requestClose, keep, discard };
}
