import { useEffect, useState, type ReactNode } from "react";
import { commands, type Palette, type ThemeMode } from "./commands";
import { ThemeContext, type ResolvedTheme } from "./theme-context";
import { applyThemeAttributes, DEFAULT_PALETTE } from "./themeAttributes";
import { useSystemPrefersDark } from "./useSystemTheme";

const PREVIEW_THEMES: readonly ThemeMode[] = ["light", "dark", "aurora", "sunset", "ocean", "forest", "glacier", "nebula", "ember", "prism"];

function previewTheme(): ThemeMode | null {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(window.location.search).get("themePreview");
  return PREVIEW_THEMES.find((theme) => theme === value) ?? null;
}

type SavedTheme = { mode: ThemeMode; palette: Palette; ready: boolean };

/** The saved mode and palette; `ready` once the store has answered (or failed). */
function useSavedTheme(preview: ThemeMode | null) {
  const [saved, setSaved] = useState<SavedTheme>({ mode: preview ?? "system", palette: DEFAULT_PALETTE, ready: Boolean(preview) });

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    Promise.all([commands.settings.getTheme(), commands.settings.getPalette()])
      .then(([mode, palette]) => {
        if (!cancelled) setSaved({ mode: mode ?? "system", palette: palette ?? DEFAULT_PALETTE, ready: true });
      })
      .catch(() => {
        // Нет доступа к Tauri store (например, окно открыто вне Tauri) — остаёмся на "system".
        if (!cancelled) setSaved((current) => ({ ...current, ready: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [preview]);

  return [saved, setSaved] as const;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preview = previewTheme();
  const [{ mode, palette, ready }, setSaved] = useSavedTheme(preview);
  const systemDark = useSystemPrefersDark();
  const effective: ResolvedTheme = mode === "system" ? (systemDark ? "dark" : "light") : mode;

  useEffect(() => applyThemeAttributes(document.documentElement, effective, palette), [effective, palette]);

  function setMode(next: ThemeMode) {
    setSaved((current) => ({ ...current, mode: next }));
    void commands.settings.setTheme(next);
  }

  function setPalette(next: Palette) {
    setSaved((current) => ({ ...current, palette: next }));
    void commands.settings.setPalette(next);
  }

  // Ждём сохранённую тему перед первым рендером, чтобы не мигнуть чужой темой.
  if (!ready) return null;

  return (
    <ThemeContext.Provider value={{ mode, effective, setMode, palette, setPalette }}>
      {children}
    </ThemeContext.Provider>
  );
}
