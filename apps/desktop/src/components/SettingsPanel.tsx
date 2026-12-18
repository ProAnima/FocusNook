import { useState } from "react";
import { LifeBuoy, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { useTheme } from "../shared/useTheme";
import { useLocale } from "../shared/useLocale";
import type { ShortcutInfo } from "../shared/useLayerToggle";
import {
  AppearanceSection,
  AutostartSection,
  DiagnosticsSection,
  LanguageSection,
  MicrophoneSection,
  NoteFoldersSection,
  ShortcutSection,
} from "./settings/PreferenceSections";
import { SyncSection } from "./settings/SyncSection";
import { FeedbackSection } from "./settings/FeedbackSection";
import { UpdateSection } from "./settings/UpdateSection";
import { TabBar, type TabDefinition } from "./TabBar";
import { useAppUpdates } from "../shared/useAppUpdates";

export type SettingsSectionKey = "general" | "sync" | "support";

function useSettingsTabs(): readonly TabDefinition<SettingsSectionKey>[] {
  const { t } = useLocale();
  return [
    { key: "general", label: t("settings.section.general"), icon: SlidersHorizontal },
    { key: "sync", label: t("settings.section.sync"), icon: RefreshCw },
    { key: "support", label: t("settings.section.support"), icon: LifeBuoy },
  ];
}

type SectionProps = { section: SettingsSectionKey; shortcutInfo: ShortcutInfo | null; isDesktop: boolean };

// One screen per concern: everyday preferences, the account's sync, and help/updates.
function SettingsSectionContent({ section, shortcutInfo, isDesktop }: SectionProps) {
  const { mode, setMode } = useTheme();
  const { t } = useLocale();
  const updates = useAppUpdates();
  if (section === "sync") return <SyncSection />;
  if (section === "support") {
    return (
      <>
        <UpdateSection {...updates} t={t} />
        <FeedbackSection t={t} />
        <DiagnosticsSection />
      </>
    );
  }
  return (
    <>
      <AppearanceSection mode={mode} setMode={setMode} />
      <LanguageSection />
      <NoteFoldersSection />
      <MicrophoneSection />
      {/* "Запускать вместе с Windows" не имеет смысла на телефоне. */}
      {isDesktop && <AutostartSection />}
      {shortcutInfo && <ShortcutSection info={shortcutInfo} />}
    </>
  );
}

export function SettingsPanel({
  shortcutInfo,
  onClose,
  isDesktop,
}: {
  shortcutInfo: ShortcutInfo | null;
  onClose: () => void;
  isDesktop: boolean;
}) {
  const { t } = useLocale();
  const tabs = useSettingsTabs();
  const [section, setSection] = useState<SettingsSectionKey>("general");

  return (
    <div className="settings-panel">
      {isDesktop && (
        <div className="settings-header">
          <span>{t("settings.title")}</span>
          <button className="icon-button" onClick={onClose} title={t("header.close")} aria-label={t("header.close")}>
            <X size={14} />
          </button>
        </div>
      )}
      <TabBar tabs={tabs} active={section} onSelect={setSection} className="settings-tabs" />
      <div className="settings-section-body" key={section}>
        <SettingsSectionContent section={section} shortcutInfo={shortcutInfo} isDesktop={isDesktop} />
      </div>
    </div>
  );
}
