import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
} = vi.hoisted(() => ({
  getAutostart: vi.fn().mockResolvedValue(false),
  setAutostart: vi.fn().mockResolvedValue(undefined),
  setMode: vi.fn(),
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
  serverSyncSetEnabled: vi.fn().mockResolvedValue({
    available: true,
    accountEmail: "user@example.com",
    accountUserId: "user-1",
    connected: true,
    displayName: "User",
    endpoint: "https://focus.proanima.net",
    mediaReady: true,
    message: null,
  }),
  serverSyncNow: vi.fn().mockResolvedValue({
    available: true,
    accountEmail: "user@example.com",
    accountUserId: "user-1",
    connected: true,
    displayName: "User",
    endpoint: "https://focus.proanima.net",
    mediaReady: true,
    message: null,
  }),
  serverSyncDeleteAccount: vi.fn().mockResolvedValue(undefined),
}));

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
  useTheme: () => ({ mode: "system", effective: "dark", setMode }),
}));

async function openSection(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name }));
}

describe("SettingsPanel", () => {
  it("splits settings into general, sync and support sections", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    expect(await screen.findByText("Тема")).toBeInTheDocument();
    expect(screen.queryByText("Экспортировать диагностику")).not.toBeInTheDocument();
    await openSection(user, "Поддержка");
    expect(screen.getByText("Экспортировать диагностику")).toBeInTheDocument();
    expect(screen.queryByText("Тема")).not.toBeInTheDocument();
    await openSection(user, "Синхронизация");
    expect(await screen.findByRole("switch")).toBeInTheDocument();
  });

  it("turns autostart on when the toggle row is clicked", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await user.click(await screen.findByText("Запускать вместе с Windows"));

    expect(setAutostart).toHaveBeenCalledWith(true);
  });

  it("switches to a live theme when its swatch is clicked", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await user.click(await screen.findByRole("button", { name: /Системная/ }));
    await user.click(await screen.findByText("Закат"));

    expect(setMode).toHaveBeenCalledWith("sunset");
  });

  it("keeps theme variants collapsed until the section is opened", async () => {
    const user = userEvent.setup();
    const { container } = render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    expect(container.querySelectorAll(".theme-row")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: /Системная/ }));
    await screen.findByText("Призма");

    expect(container.querySelectorAll(".theme-row")).toHaveLength(10);
  });

  it("hides the autostart section on the mobile shell", async () => {
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop={false} />);

    await screen.findByText("Тема");
    expect(screen.queryByText("Настройки")).not.toBeInTheDocument();
    expect(screen.queryByText("Запускать вместе с Windows")).not.toBeInTheDocument();
  });

  it("shows the active shortcut and flags a fallback", () => {
    render(
      <SettingsPanel
        shortcutInfo={{ shortcut: "ctrl+alt+space", isFallback: true }}
        onClose={() => {}}
        isDesktop
      />,
    );

    expect(screen.getByText(/CTRL \+ ALT \+ SPACE/)).toBeInTheDocument();
    expect(screen.getByText(/запасной/)).toBeInTheDocument();
  });

  it("switches the UI language when a language option is clicked", async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />
      </LocaleProvider>,
    );

    await screen.findByText("Настройки");
    await user.click(screen.getByRole("button", { name: "Язык" }));
    await user.click(screen.getByRole("option", { name: "English" }));

    expect(setLocale).toHaveBeenCalledWith("en");
    expect(await screen.findByText("Settings")).toBeInTheDocument();
  });

  it("offers ten popular UI languages", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await user.click(screen.getByRole("button", { name: "Язык" }));

    expect(screen.getAllByRole("option")).toHaveLength(10);
  });

  it("stores the note folder sorting preference", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await user.click(await screen.findByText("По имени"));

    expect(setNoteFolderSort).toHaveBeenCalledWith("name");
  });

  it("shows the saved path after exporting diagnostics", async () => {
    exportDiagnostics.mockResolvedValue("C:\\Users\\test\\AppData\\diagnostics-2026-07-05.json");
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Поддержка");
    await user.click(screen.getByText("Экспортировать диагностику"));

    expect(await screen.findByText(/diagnostics-2026-07-05\.json/)).toBeInTheDocument();
  });

  it("shows an error when the diagnostics export fails", async () => {
    exportDiagnostics.mockRejectedValue(new Error("disk full"));
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Поддержка");
    await user.click(screen.getByText("Экспортировать диагностику"));

    expect(await screen.findByText("Не удалось экспортировать диагностику")).toBeInTheDocument();
  });

  it("shows the local sync operation journal status", async () => {
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);
    await openSection(user, "Синхронизация");

    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(await screen.findByText("devicehash")).toBeInTheDocument();
    expect(await screen.findByText("2026-07-06 12:30:00")).toBeInTheDocument();
  });

  it("enables sync for the active local account", async () => {
    const disconnected = {
      available: true, accountEmail: null, accountUserId: null, connected: false,
      displayName: null, endpoint: null, mediaReady: false, message: null,
    };
    const connected = {
      available: true, accountEmail: "user@example.com", accountUserId: "user-1", connected: true,
      displayName: "User", endpoint: "https://focus.proanima.net", mediaReady: true, message: null,
    };
    serverSyncStatus.mockReset()
      .mockResolvedValueOnce(disconnected)
      .mockResolvedValueOnce(disconnected)
      .mockResolvedValue(connected);
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Синхронизация");
    await user.click(await screen.findByRole("switch"));
    await user.type(screen.getByPlaceholderText("Подтвердите пароль аккаунта"), "StrongPass123");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByText("Включить"));

    expect(serverSyncSetEnabled).toHaveBeenCalledWith(true, "StrongPass123", true);
    expect(await screen.findByText("user@example.com")).toBeInTheDocument();
  });

  it("runs sync manually for a connected account", async () => {
    serverSyncStatus.mockResolvedValue({
      available: true,
      accountEmail: "user@example.com",
      accountUserId: "user-1",
      connected: true,
      displayName: "User",
      endpoint: "https://focus.proanima.net",
      mediaReady: true,
      message: null,
    });
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Синхронизация");
    await user.click(await screen.findByText("Синхронизировать"));

    expect(serverSyncNow).toHaveBeenCalledOnce();
  });

  it("deletes a connected server account only after password confirmation", async () => {
    serverSyncStatus.mockResolvedValue({
      available: true,
      accountEmail: "user@example.com",
      accountUserId: "user-1",
      connected: true,
      displayName: "User",
      endpoint: "https://focus.proanima.net",
      mediaReady: true,
      message: null,
    });
    const user = userEvent.setup();
    render(<SettingsPanel shortcutInfo={null} onClose={() => {}} isDesktop />);

    await openSection(user, "Синхронизация");
    await user.click(await screen.findByText("Удалить аккаунт и данные"));
    await user.type(screen.getByPlaceholderText("Пароль"), "StrongPass123");
    await user.click(screen.getByText("Удалить безвозвратно"));

    expect(serverSyncDeleteAccount).toHaveBeenCalledWith("StrongPass123");
  });
});
