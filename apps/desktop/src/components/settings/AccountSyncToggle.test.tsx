import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerSyncStatus } from "../../shared/commands/types";
import { AccountSyncToggle } from "./AccountSyncToggle";

const backend = vi.hoisted(() => ({ status: vi.fn(), setEnabled: vi.fn(), syncNow: vi.fn() }));
vi.mock("../../shared/commands", () => ({ commands: { serverSync: backend } }));
vi.mock("../../shared/useLocale", () => ({ useLocale: () => ({ t: (key: string) => ({
  "account.sync": "Синхронизация", "account.syncHint": "Синхронизация между устройствами",
  "account.localOnlySyncHint": "Эти данные сохранены только на этом устройстве. Для синхронизации выберите ваш аккаунт.",
})[key] ?? key }) }));

const status: ServerSyncStatus = { available: true, accountEmail: null, accountUserId: null,
  connected: false, displayName: null, endpoint: null, mediaReady: false, message: null };
beforeEach(() => {
  vi.resetAllMocks();
  backend.status.mockResolvedValue(status);
  backend.setEnabled.mockResolvedValue({ ...status, connected: true });
});

describe("AccountSyncToggle local-only restriction", () => {
  it("disables sync for a preserved local-only vault and explains how to sync the account instead", async () => {
    backend.status.mockResolvedValue({ ...status, available: false, message: "local_only" });
    const user = userEvent.setup();
    render(<AccountSyncToggle refreshKey={0} onConnectionChange={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("switch")).toBeDisabled());
    expect(screen.getByText("Эти данные сохранены только на этом устройстве. Для синхронизации выберите ваш аккаунт.")).toBeInTheDocument();
    await user.click(screen.getByRole("switch"));
    expect(screen.queryByPlaceholderText("account.syncConfirm")).not.toBeInTheDocument();
    expect(backend.setEnabled).not.toHaveBeenCalled();
    expect(backend.syncNow).not.toHaveBeenCalled();
  });

  it("preserves the existing enable flow for other unavailable statuses", async () => {
    backend.status.mockResolvedValue({ ...status, available: false, message: "server_unavailable" });
    const onConnectionChange = vi.fn();
    const user = userEvent.setup();
    render(<AccountSyncToggle refreshKey={0} onConnectionChange={onConnectionChange} />);
    await user.click(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).toBeEnabled();
    expect(screen.queryByText(/Эти данные сохранены только/)).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("account.syncConfirm"), "AuthenticatedPass123");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "account.syncEnable" }));
    expect(backend.setEnabled).toHaveBeenCalledExactlyOnceWith(true, "AuthenticatedPass123", true);
    expect(onConnectionChange).toHaveBeenCalledOnce();
  });

  it("closes an open confirmation when refresh selects a local-only vault and restores the toggle for a remote account", async () => {
    const user = userEvent.setup();
    const onConnectionChange = vi.fn();
    const { rerender } = render(<AccountSyncToggle refreshKey={0} onConnectionChange={onConnectionChange} />);
    await user.click(screen.getByRole("switch"));
    expect(screen.getByPlaceholderText("account.syncConfirm")).toBeInTheDocument();
    backend.status.mockResolvedValue({ ...status, available: false, message: "local_only" });
    rerender(<AccountSyncToggle refreshKey={1} onConnectionChange={onConnectionChange} />);
    await waitFor(() => expect(screen.getByRole("switch")).toBeDisabled());
    expect(screen.queryByPlaceholderText("account.syncConfirm")).not.toBeInTheDocument();
    backend.status.mockResolvedValue(status);
    rerender(<AccountSyncToggle refreshKey={2} onConnectionChange={onConnectionChange} />);
    await waitFor(() => expect(screen.getByRole("switch")).toBeEnabled());
    expect(screen.getByText("Синхронизация между устройствами")).toBeInTheDocument();
    expect(backend.setEnabled).not.toHaveBeenCalled();
  });
});
