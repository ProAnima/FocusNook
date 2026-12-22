import type { ReactNode } from "react";
import { useLocale } from "../../shared/useLocale";
import { useAppUpdates } from "../../shared/useAppUpdates";
import type { ShortcutInfo } from "../../shared/useLayerToggle";
import { ThemePicker } from "../ThemePicker";
import {
  AutostartSection,
  DiagnosticsSection,
  LanguageSection,
  MicrophoneSection,
  NoteFoldersSection,
  ShortcutSection,
} from "./PreferenceSections";
import { SyncSection } from "./SyncSection";
import { UpdateSection } from "./UpdateSection";
import { FeedbackSection } from "./FeedbackSection";
import { PrivacySection } from "./PrivacySection";
import { AboutSection } from "./AboutSection";
import { ResetSettingsRow } from "./ResetSettingsRow";
import { TourRow } from "./TourRow";
import type { SettingsSectionKey } from "./settingsSections";

export type SectionContentProps = {
  section: SettingsSectionKey;
  shortcutInfo: ShortcutInfo | null;
  isDesktop: boolean;
};

function Group({ children }: { children: ReactNode }) {
  return <section className="pa-section"><div className="pa-group">{children}</div></section>;
}

function UpdatesContent() {
  const { t } = useLocale();
  const updates = useAppUpdates();
  return <UpdateSection {...updates} t={t} />;
}

function AboutContent() {
  const { t } = useLocale();
  return (
    <>
      <AboutSection />
      <FeedbackSection t={t} />
    </>
  );
}

/** One settings section; the order and visibility live in settingsSections.ts. */
export function SectionContent({ section, shortcutInfo, isDesktop }: SectionContentProps) {
  switch (section) {
    case "general":
      return (
        <Group>
          <LanguageSection />
          {/* "Запускать вместе с Windows" не имеет смысла на телефоне. */}
          {isDesktop && <AutostartSection />}
          <TourRow />
        </Group>
      );
    case "appearance":
      return <ThemePicker />;
    case "notes":
      return <Group><NoteFoldersSection /><MicrophoneSection /></Group>;
    case "hotkeys":
      return <Group><ShortcutSection info={shortcutInfo} /></Group>;
    case "account":
      return <SyncSection />;
    case "updates":
      return <UpdatesContent />;
    case "privacy":
      return <PrivacySection />;
    case "advanced":
      return <Group><ResetSettingsRow isDesktop={isDesktop} /><DiagnosticsSection /></Group>;
    case "about":
      return <AboutContent />;
  }
}
