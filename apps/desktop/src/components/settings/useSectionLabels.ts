import { useLocale } from "../../shared/useLocale";
import { useBrandText } from "../../shared/useBrandText";
import type { SettingsSectionKey } from "./settingsSections";

/** Section names: the studio's shared names, FocusNook's own for its sections. */
export function useSectionLabels(): Record<SettingsSectionKey, string> {
  const { t } = useLocale();
  const b = useBrandText();
  return {
    general: b("settings.section.general"),
    appearance: b("settings.section.appearance"),
    notes: t("settings.section.notes"),
    agents: t("settings.mcp"),
    hotkeys: b("settings.section.hotkeys"),
    // The brand name is "Account and licence"; FocusNook is free and has no licence.
    account: t("settings.section.account"),
    updates: b("settings.section.updates"),
    privacy: b("settings.section.privacy"),
    advanced: b("settings.section.advanced"),
    about: b("settings.section.about"),
  };
}
