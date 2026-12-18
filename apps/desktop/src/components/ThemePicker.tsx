import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { useTheme, type ThemeMode } from "../shared/useTheme";
import type { Palette } from "../shared/commands";
import { LIVE_THEMES, type ThemeCatalogItem } from "../shared/themeCatalog";
import { useLocale } from "../shared/useLocale";
import { useBrandText } from "../shared/useBrandText";

type ThemePreviewStyle = CSSProperties & {
  "--theme-preview-a": string;
  "--theme-preview-b": string;
  "--theme-preview-c": string;
};

function themePreviewStyle(option: ThemeCatalogItem): ThemePreviewStyle {
  const [a, b, c] = option.preview;
  return { "--theme-preview-a": a, "--theme-preview-b": b, "--theme-preview-c": c };
}

const BRAND_MODES = [
  ["system", "settings.theme.system"],
  ["light", "settings.theme.light"],
  ["dark", "settings.theme.dark"],
] as const;

/** Theme mode as the brand names it: Same as system, Light, Dark (pa-seg). */
function ModeSwitch({ mode, setMode }: { mode: ThemeMode; setMode: (mode: ThemeMode) => void }) {
  const b = useBrandText();
  return (
    <div className="pa-row">
      <div className="pa-row-text"><b>{b("settings.theme.mode.label")}</b></div>
      <div className="pa-seg settings-seg" role="group" aria-label={b("settings.theme.mode.label")}>
        {BRAND_MODES.map(([value, key]) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>
            {b(key)}
          </button>
        ))}
      </div>
    </div>
  );
}

const PALETTES: readonly [Palette, "settings.palette.proanima" | "settings.palette.graphite"][] = [
  ["proanima", "settings.palette.proanima"],
  ["graphite", "settings.palette.graphite"],
];

/**
 * Brand palette of the light and dark modes (proanima-brand `palettes`,
 * FocusNook offers proanima and graphite). A live theme paints its own
 * surfaces, so the switch rests while one is on.
 */
function PaletteSwitch({ live }: { live: boolean }) {
  const { palette, setPalette } = useTheme();
  const { t } = useLocale();
  const b = useBrandText();
  return (
    <div className="pa-row">
      <div className="pa-row-text">
        <b>{b("settings.theme.palette.label")}</b>
        {live && <span>{t("settings.paletteLiveHint")}</span>}
      </div>
      <div className="pa-seg settings-seg" role="group" aria-label={b("settings.theme.palette.label")}>
        {PALETTES.map(([value, key]) => (
          <button key={value} type="button" aria-pressed={palette === value} disabled={live} onClick={() => setPalette(value)}>
            {t(key)}
          </button>
        ))}
      </div>
    </div>
  );
}

function LiveThemeRow({ option, active, onSelect }: {
  option: ThemeCatalogItem;
  active: boolean;
  onSelect: (mode: ThemeMode) => void;
}) {
  const { t } = useLocale();
  return (
    <button
      type="button"
      className={`pa-row theme-row ${active ? "is-active" : ""}`}
      aria-pressed={active}
      onClick={() => onSelect(option.mode)}
    >
      <span className="theme-preview is-live" style={themePreviewStyle(option)} aria-hidden="true" />
      <span className="pa-row-text">
        <b>{t(option.nameKey)}</b>
        <span>{t(option.descriptionKey)}</span>
      </span>
      <span className="theme-row-check" aria-hidden="true">{active && <Check size={16} />}</span>
    </button>
  );
}

/**
 * Appearance: the brand theme mode and palette, then FocusNook's own live
 * themes (a live theme replaces the mode; picking a mode again leaves it).
 */
export function ThemePicker() {
  const { mode, setMode } = useTheme();
  const { t } = useLocale();
  const live = LIVE_THEMES.some((option) => option.mode === mode);
  return (
    <>
      <section className="pa-section">
        <div className="pa-group">
          <ModeSwitch mode={mode} setMode={setMode} />
          <PaletteSwitch live={live} />
        </div>
      </section>
      <section className="pa-section" aria-labelledby="live-themes-title">
        <h3 className="pa-section-title" id="live-themes-title">{t("settings.liveThemes")}</h3>
        <div className="pa-group theme-list">
          {LIVE_THEMES.map((option) => (
            <LiveThemeRow key={option.mode} option={option} active={option.mode === mode} onSelect={setMode} />
          ))}
        </div>
      </section>
    </>
  );
}
