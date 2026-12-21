import { useEffect, useState } from "react";
import {
  BellRing,
  CalendarDays,
  NotebookPen,
  LogOut,
  Settings as SettingsIcon,
} from "lucide-react";
import { commands, isAlertWindow, type FolderRailSide } from "./shared/commands";
import { ThemeProvider } from "./shared/theme";
import { LocaleProvider } from "./shared/locale";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { useLayerToggle, type ShortcutInfo } from "./shared/useLayerToggle";
import { useDesktopCursorPassthrough } from "./shared/useDesktopCursorPassthrough";
import { useLiveBackgroundPointer } from "./shared/useLiveBackgroundPointer";
import { useServerSyncWakeup } from "./shared/useServerSyncWakeup";
import { useLocale } from "./shared/useLocale";
import { useProfiles } from "./shared/useProfiles";
import { useTheme } from "./shared/useTheme";
import type { ResolvedTheme } from "./shared/theme-context";
import { useSettingsShortcut } from "./shared/useSettingsShortcut";
import { SettingsPanel } from "./components/SettingsPanel";
import { DayView } from "./components/DayView";
import { ZenView } from "./components/ZenView";
import { useZenMode } from "./shared/useZenMode";
import { ZenHeader } from "./components/ZenHeader";
import { NotesView } from "./components/NotesView";
import { RemindersView } from "./components/RemindersView";
import { ReminderAlert } from "./components/ReminderAlert";
import { LiveBackground } from "./components/LiveBackground";
import { OverlayHeader } from "./components/OverlayHeader";
import { TabBar, type TabDefinition } from "./components/TabBar";
import { WindowResizeHandles } from "./components/WindowResizeHandles";
import { AccountGate } from "./components/AccountGate";
import { AccountWindowChrome } from "./components/AccountWindowChrome";
import { AccountStartupError } from "./components/AccountStartupError";
import { UpdateProvider } from "./components/updates/UpdateProvider";
import { UpdateNotice } from "./components/updates/UpdateNotice";
import { FirstRunTour } from "./components/tour/FirstRunTour";
import { TourProvider } from "./shared/tour/TourProvider";
import { useTourOpens } from "./shared/useTour";
import "./App.css";

type TabKey = "day" | "notes" | "reminders" | "settings";

function useMainTabs(): readonly TabDefinition<TabKey>[] {
  const { t } = useLocale();
  return [
    { key: "day", label: t("nav.day"), icon: CalendarDays },
    { key: "notes", label: t("nav.notes"), icon: NotebookPen },
    { key: "reminders", label: t("nav.reminders"), icon: BellRing },
  ];
}

function useMobileTabs(): readonly TabDefinition<TabKey>[] {
  const { t } = useLocale();
  const mainTabs = useMainTabs();
  return [...mainTabs, { key: "settings", label: t("nav.settings"), icon: SettingsIcon }];
}

function TabContent({
  tab,
  shortcutInfo,
  onCloseSettings,
  isDesktop,
}: {
  tab: TabKey;
  shortcutInfo: ShortcutInfo | null;
  onCloseSettings: () => void;
  isDesktop: boolean;
}) {
  switch (tab) {
    case "day":
      return <DayView />;
    case "notes":
      return <NotesView isDesktop={isDesktop} />;
    case "reminders":
      return <RemindersView />;
    case "settings":
      return (
        <SettingsPanel shortcutInfo={shortcutInfo} onClose={onCloseSettings} isDesktop={isDesktop} />
      );
  }
}

interface DesktopShellProps {
  front: boolean;
  toggleLayer: () => void;
  shortcutInfo: ShortcutInfo | null;
  theme: ResolvedTheme;
  folderRailSide: FolderRailSide;
  accounts: ReturnType<typeof useProfiles>;
}

// Desktop: тихий угловой оверлей (раздел 12 ТЗ) — настройки нарочно не
// четвёртая вкладка, а ненавязчивый экран за иконкой в шапке.
function DesktopShell({ front, toggleLayer, shortcutInfo, theme, folderRailSide, accounts }: DesktopShellProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("day");
  const [showSettings, setShowSettings] = useState(false);
  const { active: zenMode, toggle: toggleZen } = useZenMode();
  const { activeProfileId, activeProfile, logout } = accounts;
  const mainTabs = useMainTabs();
  useSettingsShortcut(() => { if (zenMode) void toggleZen(); setShowSettings(true); });
  useTourOpens(() => { if (zenMode) void toggleZen(); setShowSettings(false); setActiveTab("day"); });

  return (
    <div className={`desktop-stage${zenMode ? " is-zen" : ""}`} data-folder-rail-side={folderRailSide}>
      <div className="overlay-shell">
        <LiveBackground theme={theme} />
        {zenMode ? <ZenHeader onExit={() => void toggleZen()} /> : <OverlayHeader
          zenMode={zenMode}
          onToggleZen={() => { void toggleZen(); setShowSettings(false); }}
          front={front}
          onToggleLayer={toggleLayer}
          showSettings={showSettings}
          onToggleSettings={() => setShowSettings((value) => !value)}
          account={activeProfile!}
          onLogout={() => void logout()}
        />}

        {!showSettings && !zenMode && <TabBar tabs={mainTabs} active={activeTab} onSelect={setActiveTab} />}

        <main className="body">
          <UpdateNotice />
          {showSettings ? (
            <SettingsPanel
              shortcutInfo={shortcutInfo}
              onClose={() => setShowSettings(false)}
              isDesktop
            />
          ) : zenMode ? (
            <ZenView key={activeProfileId} />
          ) : (
            <TabContent
              key={activeProfileId}
              tab={activeTab}
              shortcutInfo={shortcutInfo}
              onCloseSettings={() => {}}
              isDesktop
            />
          )}
        </main>
        <WindowResizeHandles zenMode={zenMode} />
      </div>
    </div>
  );
}

function useFolderRailSide(isDesktop: boolean): FolderRailSide {
  const [side, setSide] = useState<FolderRailSide>("left");

  useEffect(() => {
    if (!isDesktop) return;

    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let intervalId: number | null = null;

    function refreshSide() {
      void commands.overlay.getFolderRailSide().then((nextSide) => {
        if (!cancelled) setSide(nextSide);
      });
    }

    refreshSide();
    intervalId = window.setInterval(refreshSide, 350);
    commands.overlay
      .onFolderRailSideChanged((nextSide) => {
        if (!cancelled) setSide(nextSide);
      })
      .then((dispose) => {
        unlisten = dispose;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (intervalId !== null) window.clearInterval(intervalId);
      unlisten?.();
    };
  }, [isDesktop]);

  return side;
}

// Mobile: полноэкранное приложение, а не растянутый десктопный виджет —
// нижняя навигация (настройки — обычный, легко доступный большим пальцем
// пункт, а не спрятанная иконка в верхнем углу) и контекстный заголовок сверху
// вместо статичного бренда.
function MobileShell({
  shortcutInfo,
  theme,
  accounts,
}: {
  shortcutInfo: ShortcutInfo | null;
  theme: ResolvedTheme;
  accounts: ReturnType<typeof useProfiles>;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("day");
  const { t } = useLocale();
  const mobileTabs = useMobileTabs();
  const activeLabel = mobileTabs.find((tab) => tab.key === activeTab)?.label ?? "";
  useSettingsShortcut(() => setActiveTab("settings"));
  useTourOpens(() => setActiveTab("day"));

  return (
    <div className="overlay-shell mobile-shell">
      <LiveBackground theme={theme} />
      <header className="mobile-topbar">
        <span className="mobile-topbar-title">{activeLabel}</span>
        <button className="icon-button" onClick={() => void accounts.logout()} title={t("account.logout")} aria-label={t("account.logout")}>
          <LogOut size={16} />
        </button>
      </header>

      <main className="body">
        <UpdateNotice />
        <TabContent
          tab={activeTab}
          shortcutInfo={shortcutInfo}
          onCloseSettings={() => setActiveTab("day")}
          isDesktop={false}
        />
      </main>

      <TabBar
        tabs={mobileTabs}
        active={activeTab}
        onSelect={setActiveTab}
        className="bottom-nav"
        iconSize={20}
      />
    </div>
  );
}

function Shell() {
  const { front, toggleLayer, shortcutInfo, isDesktop } = useLayerToggle();
  const { effective } = useTheme();
  const folderRailSide = useFolderRailSide(isDesktop);
  const accounts = useProfiles();
  useDesktopCursorPassthrough(isDesktop);
  useLiveBackgroundPointer(effective);
  useServerSyncWakeup();
  if (accounts.loading) return <div className="account-gate" />;
  if (accounts.loadError) {
    const error = <AccountStartupError onRetry={() => void accounts.reload()} />;
    return isDesktop ? <AccountWindowChrome>{error}</AccountWindowChrome> : error;
  }
  const setupRequired = !accounts.activeProfile?.accountConfigured && !accounts.activeProfile?.localOnly;
  if (setupRequired || accounts.sessionLocked) {
    const gate = (
      <AccountGate
        theme={effective}
        accounts={accounts.profiles}
        activeAccount={accounts.activeProfile}
        setupRequired={setupRequired}
        onConfigure={accounts.configureAccount}
        onCreate={accounts.createAccount}
        onSignIn={accounts.switchAccount}
        onExistingSignIn={accounts.signInExistingAccount}
      />
    );
    return isDesktop ? <AccountWindowChrome>{gate}</AccountWindowChrome> : gate;
  }
  return (
    <TourProvider>
      {isDesktop ? (
        <DesktopShell
          front={front}
          toggleLayer={toggleLayer}
          shortcutInfo={shortcutInfo}
          theme={effective}
          folderRailSide={folderRailSide}
          accounts={accounts}
        />
      ) : (
        <MobileShell shortcutInfo={shortcutInfo} theme={effective} accounts={accounts} />
      )}
      <FirstRunTour />
    </TourProvider>
  );
}

export default function App() {
  return (
    <LocaleProvider>
      <AppErrorBoundary>
        <ThemeProvider>{isAlertWindow() ? <ReminderAlert /> : <UpdateProvider><Shell /></UpdateProvider>}</ThemeProvider>
      </AppErrorBoundary>
    </LocaleProvider>
  );
}
