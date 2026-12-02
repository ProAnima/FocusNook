import { useEffect } from "react";
import { isLiveTheme, type ResolvedTheme } from "./theme-context";
import { mountLiveBackgroundPointer } from "./liveBackgroundPointer";

// Fallback parallax updates CSS variables without re-rendering the React tree.
export function useLiveBackgroundPointer(effective: ResolvedTheme) {
  useEffect(() => {
    if (!isLiveTheme(effective)) return;
    return mountLiveBackgroundPointer();
  }, [effective]);
}
