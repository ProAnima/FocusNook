import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrivacySection } from "./PrivacySection";

const { exportUserData, serverSyncStatus } = vi.hoisted(() => ({
  exportUserData: vi.fn(),
  serverSyncStatus: vi.fn(),
}));

vi.mock("../../shared/commands", () => ({
  commands: {
    dataExport: { exportUserData },
    legal: { openPrivacy: vi.fn().mockResolvedValue(undefined) },
    serverSync: {
      status: serverSyncStatus,
      onCompleted: vi.fn().mockResolvedValue(() => {}),
      deleteAccount: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

const SUMMARY = {
  path: "C:\\Users\\test\\Downloads\\FocusNook-export-2026-12-18-101500",
  tasks: 3, noteFolders: 1, notes: 2, reminders: 1, audioFiles: 1, audioMissing: 0,
};

describe("PrivacySection", () => {
  beforeEach(() => {
    exportUserData.mockReset();
    serverSyncStatus.mockReset().mockResolvedValue({ connected: false, accountUserId: null });
  });

  it("says what the export holds, then shows the folder it wrote", async () => {
    exportUserData.mockResolvedValue(SUMMARY);
    const user = userEvent.setup();
    render(<PrivacySection />);

    expect(screen.getByText(/голосовые записи — отдельными файлами WebM/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Выгрузить мои данные" }));

    expect(exportUserData).toHaveBeenCalledOnce();
    expect(await screen.findByText(/FocusNook-export-2026-12-18-101500/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("flags voice recordings it could not read instead of dropping them silently", async () => {
    exportUserData.mockResolvedValue({ ...SUMMARY, audioMissing: 2 });
    const user = userEvent.setup();
    render(<PrivacySection />);

    await user.click(screen.getByRole("button", { name: "Выгрузить мои данные" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось прочитать голосовых записей: 2.");
  });

  it("shows an error when the export fails", async () => {
    exportUserData.mockRejectedValue(new Error("disk full"));
    const user = userEvent.setup();
    render(<PrivacySection />);

    await user.click(screen.getByRole("button", { name: "Выгрузить мои данные" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось выгрузить данные");
  });

  it("offers account deletion only while a sync account is connected", async () => {
    serverSyncStatus.mockResolvedValue({ connected: true, accountUserId: "user-1" });
    render(<PrivacySection />);

    expect(await screen.findByText("Удалить аккаунт и данные")).toBeInTheDocument();
  });

  it("hides account deletion without a sync account", async () => {
    render(<PrivacySection />);

    await vi.waitFor(() => expect(serverSyncStatus).toHaveBeenCalled());
    expect(screen.queryByText("Удалить аккаунт и данные")).not.toBeInTheDocument();
  });
});
