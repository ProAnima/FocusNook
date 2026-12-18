import { useState } from "react";
import { ChevronLeft, X } from "lucide-react";
import { useLocale } from "../shared/useLocale";
import { useMediaQuery } from "../shared/useMediaQuery";
import { useMcpAvailable } from "../shared/useMcp";
import type { ShortcutInfo } from "../shared/useLayerToggle";
import { SettingsNav } from "./settings/SettingsNav";
import { SectionContent } from "./settings/SectionContent";
import { useSectionLabels } from "./settings/useSectionLabels";
import { settingsView, visibleSections, type SettingsSectionKey } from "./settings/settingsSections";

export type { SettingsSectionKey } from "./settings/settingsSections";

/** Side-by-side list and section from this width up (brand layout: wide settings). */
const WIDE_SETTINGS = "(min-width: 640px)";

function SettingsHeader({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  return (
    <div className="settings-header">
      <span>{t("settings.title")}</span>
      <button className="icon-button" onClick={onClose} title={t("header.close")} aria-label={t("header.close")}>
        <X size={14} />
      </button>
    </div>
  );
}

function PageTitle({ title, onBack }: { title: string; onBack: (() => void) | null }) {
  const { t } = useLocale();
  return (
    <div className="settings-page-title">
      {onBack && (
        <button
          type="button"
          className="pa-btn pa-btn--ghost settings-back"
          onClick={onBack}
          aria-label={t("settings.allSections")}
          title={t("settings.allSections")}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      <h2>{title}</h2>
    </div>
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
  const labels = useSectionLabels();
  const wide = useMediaQuery(WIDE_SETTINGS);
  const [selected, setSelected] = useState<SettingsSectionKey | null>(null);
  const agents = useMcpAvailable(isDesktop);
  const sections = visibleSections({ isDesktop, agents });
  const { showList, page } = settingsView(selected, wide, sections);

  return (
    <div className={`settings-panel${wide ? " settings-panel--wide" : ""}`}>
      {isDesktop && <SettingsHeader onClose={onClose} />}
      <div className="settings-layout">
        {showList && <SettingsNav sections={sections} current={page} onSelect={setSelected} label={t("settings.title")} />}
        {page && (
          <div className="settings-page" key={page}>
            <PageTitle title={labels[page]} onBack={wide ? null : () => setSelected(null)} />
            <SectionContent section={page} shortcutInfo={shortcutInfo} isDesktop={isDesktop} />
          </div>
        )}
      </div>
    </div>
  );
}
