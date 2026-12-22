import { Pin, PinOff, Focus, Settings as SettingsIcon, X, type LucideIcon } from "lucide-react";
import { commands, type Profile } from "../shared/commands";
import { useLocale } from "../shared/useLocale";
import { ProfileSwitcher } from "./ProfileSwitcher";

function HeaderButton({
  icon: Icon,
  title,
  active,
  onClick,
  tour,
}: {
  icon: LucideIcon;
  title: string;
  active?: boolean;
  onClick: () => void;
  /** The part of the window the first-run tour points at. */
  tour?: string;
}) {
  return (
    <button
      className={`icon-button ${active ? "is-active" : ""}`}
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={active}
      data-tour={tour}
    >
      <Icon size={14} />
    </button>
  );
}

interface OverlayHeaderProps {
  zenMode: boolean;
  onToggleZen: () => void;
  front: boolean;
  onToggleLayer: () => void;
  showSettings: boolean;
  onToggleSettings: () => void;
  account: Profile;
  onLogout: () => void;
}

// Только для десктопа (см. App.tsx::DesktopShell) — на Android своя шапка
// (MobileShell), always-on-top и это меню там не нужны.
export function OverlayHeader({
  zenMode,
  onToggleZen,
  front,
  onToggleLayer,
  showSettings,
  onToggleSettings,
  account,
  onLogout,
}: OverlayHeaderProps) {
  const { t } = useLocale();
  return (
    <header className="drag-zone" data-tauri-drag-region>
      <div className="header-left">
        <ProfileSwitcher
          account={account}
          onLogout={onLogout}
        />
        <span className="brand">FocusNook</span>
      </div>
      <div className="header-actions">
        <HeaderButton icon={Focus} active={zenMode} onClick={onToggleZen} title={zenMode ? t("zen.exit") : t("zen.enter")} tour="zen" />
        <HeaderButton
          icon={front ? Pin : PinOff}
          active={front}
          onClick={onToggleLayer}
          title={front ? t("header.pinOff") : t("header.pinOn")}
          tour="pin"
        />
        <HeaderButton icon={SettingsIcon} active={showSettings} onClick={onToggleSettings} title={t("header.settings")} tour="settings" />
        <HeaderButton icon={X} onClick={() => void commands.overlay.close()} title={t("header.close")} />
      </div>
    </header>
  );
}
