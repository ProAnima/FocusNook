import {
  Cable,
  ChevronRight,
  Info,
  Keyboard,
  NotepadText,
  Palette,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  User,
  type LucideIcon,
} from "lucide-react";
import type { SettingsSectionKey } from "./settingsSections";
import { useSectionLabels } from "./useSectionLabels";

// Icons from the brand set (proanima-brand icon.ui, Lucide).
const SECTION_ICONS: Record<SettingsSectionKey, LucideIcon> = {
  general: SlidersHorizontal,
  appearance: Palette,
  notes: NotepadText,
  agents: Cable,
  hotkeys: Keyboard,
  account: User,
  updates: RefreshCw,
  privacy: ShieldCheck,
  advanced: Settings2,
  about: Info,
};

/** The list of settings sections (pa-nav). */
export function SettingsNav({ sections, current, onSelect, label }: {
  sections: readonly SettingsSectionKey[];
  current: SettingsSectionKey | null;
  onSelect: (key: SettingsSectionKey) => void;
  label: string;
}) {
  const labels = useSectionLabels();
  return (
    <nav className="pa-nav settings-nav" aria-label={label}>
      {sections.map((key) => {
        const Icon = SECTION_ICONS[key];
        return (
          <button
            key={key}
            type="button"
            className="pa-nav-item"
            aria-current={current === key ? "page" : undefined}
            onClick={() => onSelect(key)}
          >
            <Icon className="pa-glyph" aria-hidden="true" />
            <span className="settings-nav-label">{labels[key]}</span>
            <ChevronRight className="settings-nav-chevron" size={14} aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
