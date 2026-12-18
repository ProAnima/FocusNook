import { useCallback, useState } from "react";
import { commands } from "./commands";
import { systemLocale } from "./systemLocale";
import { DEFAULT_PALETTE } from "./themeAttributes";
import { useLocale } from "./useLocale";
import { useTheme } from "./useTheme";

export type ResetSettingsState = "idle" | "busy" | "done" | "failed";

/**
 * "Сбросить настройки" (brand rules set-data, set-defaults): forgets the
 * stored preferences, turns autostart off and puts the live theme and
 * language back to "as in the system" - all of it applies at once, nothing
 * needs a restart. Tasks, notes, reminders and the account are not touched.
 */
export function useResetSettings(isDesktop: boolean) {
  const { setMode, setPalette } = useTheme();
  const { setLocale } = useLocale();
  const [state, setState] = useState<ResetSettingsState>("idle");

  const reset = useCallback(async () => {
    setState("busy");
    try {
      await commands.settings.resetPreferences();
      // Autostart exists on the desktop only; the phone has no such plugin.
      if (isDesktop) await commands.settings.setAutostart(false);
      setMode("system");
      setPalette(DEFAULT_PALETTE);
      setLocale(systemLocale());
      setState("done");
    } catch {
      setState("failed");
    }
  }, [isDesktop, setLocale, setMode, setPalette]);

  return { state, reset };
}
