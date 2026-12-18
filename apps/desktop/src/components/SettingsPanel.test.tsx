import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsPanel } from "./SettingsPanel";
import { LocaleProvider } from "../shared/locale";

vi.mock("../shared/useAppUpdates", () => ({ useAppUpdates: () => ({
  updates: { snapshot: { phase: "idle", offer: null, received: 0, error: null, lastChecked: null },
    actionError: null, check: vi.fn(), download: vi.fn(), cancel: vi.fn(),
    install: vi.fn(), openDownload: vi.fn() },
  prepareForInstall: async () => true,
}) }));

const {
  getAutostart,
  setAutostart,
  setMode,
  setPalette,
  getLocale,
  setLocale,
  getMicrophoneDeviceId,
  setMicrophoneDeviceId,
  getNoteFolderSort,
  setNoteFolderSort,
  exportDiagnostics,
  syncReadiness,
  syncStatus,
  syncStart,
  syncDisconnect,
  serverSyncStatus,
  serverSyncSetEnabled,
  serverSyncNow,
  serverSyncDeleteAccount,
  CONNECTED,
} = vi.hoisted(() => {
  const CONNECTED = {
    available: true,
    accountEmail: "user@example.com",
    accountUserId: "user-1",
    connected: true,
    displayName: "User",
    endpoint: "https://focus.proanima.net",
    mediaReady: true,
    message: null,
  };
  return {
    getAutostart: vi.fn().mockResolvedValue(false),
    setAutostart: vi.fn().mockResolvedValue(undefined),
    setMode: vi.fn(),
    setPalette: vi.fn(),
    getLocale: vi.fn().mockResolvedValue(null),
    setLocale: vi.fn().mockResolvedValue(undefined),
    getMicrophoneDeviceId: vi.fn().mockResolvedValue(null),
    setMicrophoneDeviceId: vi.fn().mockResolvedValue(undefined),
    getNoteFolderSort: vi.fn().mockResolvedValue("recent"),
    setNoteFolderSort: vi.fn().mockResolvedValue(undefined),
    exportDiagnostics: vi.fn(),
    syncReadiness: vi.fn().mockResolvedValue({
      profileIdHash: "profilehash",
      deviceIdHash: "devicehash",
      operationCount: 7,
      lastOperationAt: "2026-07-06 12:30:00",
      lastOperationHlc: "2026-07-06T12:30:00.000Z-0000-device",
    }),
    syncStatus: vi.fn().mockResolvedValue({ connected: false }),
    syncStart: vi.fn().mockResolvedValue(undefined),
    syncDisconnect: vi.fn().mockResolvedValue(undefined),
    serverSyncStatus: vi.fn().mockResolvedValue({
      available: true,
      accountEmail: null,
      accountUserId: null,
      connected: false,
      displayName: null,
      endpoint: null,
      mediaReady: false,
      message: null,
    }),
    serverSyncSetEnabled: vi.fn().mockResolvedValue(CONNECTED),
    serverSyncNow: vi.fn().mockResolvedValue(CONNECTED),
    serverSyncDeleteAccount: vi.fn().mockResolvedValue(undefined),
    CONNECTED,
  };
});

vi.mock("../shared/commands", () => ({
  commands: {
    settings: {
      getAutostart,
      setAutostart,
      getLocale,
      setLocale,
      getMicrophoneDeviceId,
      setMicrophoneDeviceId,
      getNoteFolderSort,
      setNoteFolderSort,
    },
    diagnostics: { export: exportDiagnostics },
    app: { version: vi.fn().mockResolvedValue("0.1.22"), openUrl: vi.fn().mockResolvedValue(undefined) },
    legal: { openPrivacy: vi.fn().mockResolvedValue(undefined) },
    sync: { readiness: syncReadiness, status: syncStatus, start: syncStart, disconnect: syncDisconnect },
    serverSync: {
      onCompleted: vi.fn().mockResolvedValue(() => {}),
      status: serverSyncStatus,
      setEnabled: serverSyncSetEnabled,
      syncNow: serverSyncNow,
      deleteAccount: serverSyncDeleteAccount,
    },
  },
}));

vi.mock("../shared/useTheme", () => ({
  useTheme: () => ({ mode: "system", effective: "dark", setMode, palette: "proanima", setPalette }),
}));

async function openSection(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name }));
}

const BRAND_ORDER = [
  "Общие",
  "Внешний вид",
  "Заметки и запись",
  "Горячие клавиши",
  "Аккаунт и синхронизация",
  "Обновления",
  "Конфиденциальность",
  "Дополнительно",
  "О программе",
];

describe("SettingsPanel", () => {
  it("lists the sections in the brand order, then opens one with a way back", async () => {
    const user = userEvent.setup();
    render(
      <SettingsPanel shortcutInfo={{ shortcut: "ctrl+alt+space", isFallback: false }} onClose={() => {}} isDesktop />,
    );

    const nav = screen.getByRole("navigation", { name: "Настройки" });
    expect(within(nav).getAllByRole("button").map((button) => button.textContent)).toEqual(BRAND_ORDER);
    await openSection(user, "Дополнительно");
    expect(screen.getByRole("heading", { name: "Дополнительно" })).toBeInTheDocument();
    expect(screen.getByText("Экспортировать диагностику")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    await openSection(user, "Все настройки");
    expect(screen.getByRole("navigation", { name: "Настройки" })).toBeInTheDocument();
  });

  it("lists Ctrl+, for the settings even without a global shortcut", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Горячие клавиши");
    expect(screen.getByLabelText("CTRL + ,")).toBeInTheDocument();
    expect(screen.queryByText("Хоткей «поверх окон»")).not.toBeInTheDocument();
  });

  it("turns autostart on when the toggle row is clicked", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Общие");
    await user.click(await screen.findByText("Запускать вместе с Windows"));

    expect(setAutostart).toHaveBeenCalledWith(true);
  });

  it("switches the theme mode and the live theme", async () => {
    const user = userEvent.setup();
    const { container } = render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Внешний вид");
    expect(screen.getByRole("button", { name: "Как в системе" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Светлая" }));
    expect(setMode).toHaveBeenCalledWith("light");
    expect(container.querySelectorAll(".theme-row")).toHaveLength(8);
    await user.click(screen.getByText("Закат"));
    expect(setMode).toHaveBeenCalledWith("sunset");
    expect(screen.getByRole("button", { name: "ProAnima" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Графит" }));
    expect(setPalette).toHaveBeenCalledWith("graphite");
  });

  it("hides the autostart row on the mobile shell", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={{ shortcut: "ctrl+alt+space", isFallback: false }} onClose={() => {}} isDesktop={false} />);

    expect(screen.queryByText("Настройки")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Горячие клавиши" })).not.toBeInTheDocument();
    await openSection(user, "Общие");
    expect(screen.getByRole("button", { name: "Язык" })).toBeInTheDocument();
    expect(screen.queryByText("Запускать вместе с Windows")).not.toBeInTheDocument();
  });

  it("shows the active shortcut and flags a fallback", async () => {
    const user = userEvent.setup();
    render(
      <SettingsPanel
        shortcutInfo={{ shortcut: "ctrl+alt+space", isFallback: true }}
        onClose={() => {}}
        isDesktop
      />,
    );

    await openSection(user, "Горячие клавиши");
    expect(screen.getByLabelText("CTRL + ALT + SPACE")).toBeInTheDocument();
    expect(screen.getByText(/запасной/)).toBeInTheDocument();
  });

  it("shows the product, version and feedback in About", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "О программе");

    expect(screen.getByText("FocusNook")).toBeInTheDocument();
    expect(screen.getByText("by ProAnima")).toBeInTheDocument();
    expect(await screen.findByText("Версия 0.1.22")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Скопировать сведения" })).toBeInTheDocument();
    expect(screen.getByText("Написать разработчику")).toBeInTheDocument();
  });

  it("states that FocusNook sends no statistics", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Конфиденциальность");

    expect(screen.getByText(/не собирает статистику/)).toBeInTheDocument();
  });

  it("switches the UI language when a language option is clicked", async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />
      </LocaleProvider>,
    );

    await screen.findByText("Настройки");
    await openSection(user, "Общие");
    await user.click(screen.getByRole("button", { name: "Язык" }));
    await user.click(screen.getByRole("option", { name: "English" }));

    expect(setLocale).toHaveBeenCalledWith("en");
    expect(await screen.findByText("Settings")).toBeInTheDocument();
  });

  it("offers ten popular UI languages", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Общие");
    await user.click(screen.getByRole("button", { name: "Язык" }));

    expect(screen.getAllByRole("option")).toHaveLength(10);
  });

  it("stores the note folder sorting preference", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Заметки и запись");
    await user.click(await screen.findByText("По имени"));

    expect(setNoteFolderSort).toHaveBeenCalledWith("name");
  });

  it("shows the saved path after exporting diagnostics", async () => {
    exportDiagnostics.mockResolvedValue("C:\\Users\\test\\AppData\\diagnostics-2026-07-05.json");
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Дополнительно");
    await user.click(screen.getByText("Экспортировать диагностику"));

    expect(await screen.findByText(/diagnostics-2026-07-05\.json/)).toBeInTheDocument();
  });

  it("shows an error when the diagnostics export fails", async () => {
    exportDiagnostics.mockRejectedValue(new Error("disk full"));
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Дополнительно");
    await user.click(screen.getByText("Экспортировать диагностику"));

    expect(await screen.findByText("Не удалось экспортировать диагностику")).toBeInTheDocument();
  });

  it("shows the local sync operation journal status", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);
    await openSection(user, "Аккаунт и синхронизация");

    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(await screen.findByText("devicehash")).toBeInTheDocument();
    expect(await screen.findByText("2026-07-06 12:30:00")).toBeInTheDocument();
  });

  it("enables sync for the active local account", async () => {
    const disconnected = {
      available: true, accountEmail: null, accountUserId: null, connected: false,
      displayName: null, endpoint: null, mediaReady: false, message: null,
    };
    // One status read on mount (the account deletion row that also read it now lives in Privacy).
    serverSyncStatus.mockReset()
      .mockResolvedValueOnce(disconnected)
      .mockResolvedValue(CONNECTED);
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Аккаунт и синхронизация");
    await user.click(await screen.findByRole("switch"));
    await user.type(screen.getByPlaceholderText("Подтвердите пароль аккаунта"), "StrongPass123");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByText("Включить"));

    expect(serverSyncSetEnabled).toHaveBeenCalledWith(true, "StrongPass123", true);
    expect(await screen.findByText("user@example.com")).toBeInTheDocument();
  });

  it("runs sync manually for a connected account", async () => {
    serverSyncStatus.mockResolvedValue(CONNECTED);
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Аккаунт и синхронизация");
    await user.click(await screen.findByText("Синхронизировать"));

    expect(serverSyncNow).toHaveBeenCalledOnce();
  });

  it("deletes a connected server account from Privacy, only after password confirmation", async () => {
    serverSyncStatus.mockResolvedValue(CONNECTED);
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Аккаунт и синхронизация");
    await screen.findByText("user@example.com");
    expect(screen.queryByText("Удалить аккаунт и данные")).not.toBeInTheDocument();
    await openSection(user, "Все настройки");
    await openSection(user, "Конфиденциальность");
    await user.click(await screen.findByText("Удалить аккаунт и данные"));
    await user.type(screen.getByPlaceholderText("Пароль"), "StrongPass123");
    await user.click(screen.getByText("Удалить безвозвратно"));

    expect(serverSyncDeleteAccount).toHaveBeenCalledWith("StrongPass123");
  });
});
