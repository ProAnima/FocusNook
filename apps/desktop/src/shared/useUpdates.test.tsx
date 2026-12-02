import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateSnapshot } from "./commands/updates";

const mocks = vi.hoisted(() => ({ status: vi.fn(), check: vi.fn(), download: vi.fn(), cancel: vi.fn(), install: vi.fn(), openDownload: vi.fn() }));
vi.mock("./commands/updates", () => ({ updatesCommands: mocks }));

const idle: UpdateSnapshot = { phase: "idle", offer: null, received: 0, error: null, lastChecked: null };
const available: UpdateSnapshot = { ...idle, phase: "available", offer: { version: "0.1.17", size: 4, kind: "windows" } };
const ready: UpdateSnapshot = { ...available, phase: "ready" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.status.mockResolvedValue(idle);
  mocks.check.mockResolvedValue(available);
  mocks.download.mockResolvedValue(ready);
  mocks.install.mockResolvedValue({ ...ready, phase: "installing" });
});

describe("useUpdates", () => {
  it("checks once after nonblocking shell startup and downloads, without installing", async () => {
    vi.resetModules();
    const { useUpdates } = await import("./useUpdates");
    vi.useFakeTimers();
    try {
      const hook = renderHook(() => useUpdates());
      expect(mocks.check).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(mocks.check).toHaveBeenCalledExactlyOnceWith(false);
      expect(mocks.download).toHaveBeenCalledTimes(1);
      expect(mocks.install).not.toHaveBeenCalled();
      hook.unmount();
      const remount = renderHook(() => useUpdates());
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      expect(mocks.check).toHaveBeenCalledTimes(1);
      remount.unmount();
    } finally { vi.useRealTimers(); }
  });

  it("keeps an ordinary offline startup silent and never installs", async () => {
    vi.resetModules();
    const { useUpdates } = await import("./useUpdates");
    mocks.check.mockResolvedValue({ ...idle, phase: "error", error: "network" });
    const hook = renderHook(() => useUpdates());
    await act(async () => { await hook.result.current.check(false); });
    expect(hook.result.current.snapshot.error).toBe("network");
    expect(hook.result.current.actionError).toBeNull();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.install).not.toHaveBeenCalled();
  });

  it("opens Android downloads explicitly and never attempts a desktop download", async () => {
    const { useUpdates } = await import("./useUpdates");
    mocks.check.mockResolvedValue({ ...available, offer: { ...available.offer, kind: "manual" } });
    const hook = renderHook(() => useUpdates());
    await act(async () => { await hook.result.current.check(); });
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.openDownload).not.toHaveBeenCalled();
    await act(async () => { await hook.result.current.openDownload(); });
    expect(mocks.openDownload).toHaveBeenCalledTimes(1);
  });

  it("requires successful draft persistence before explicitly launching installation", async () => {
    const { useUpdates } = await import("./useUpdates");
    const hook = renderHook(() => useUpdates());
    await act(async () => { await hook.result.current.install(async () => false); });
    expect(mocks.install).not.toHaveBeenCalled();
    expect(hook.result.current.actionError).toBe("drafts");
    await act(async () => { await hook.result.current.install(async () => { throw new Error("save failed"); }); });
    expect(mocks.install).not.toHaveBeenCalled();
    await act(async () => { await hook.result.current.install(async () => true); });
    expect(mocks.install).toHaveBeenCalledTimes(1);
  });

  it("shows progress during a pending download and blocks duplicate actions", async () => {
    const { useUpdates } = await import("./useUpdates");
    let finish: (value: UpdateSnapshot) => void = () => {};
    mocks.download.mockImplementation(() => new Promise<UpdateSnapshot>((resolve) => { finish = resolve; }));
    mocks.status.mockResolvedValue({ ...available, phase: "downloading", received: 2 });
    const hook = renderHook(() => useUpdates());
    let pending: Promise<void>;
    act(() => { pending = hook.result.current.check(); });
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    await act(async () => { await hook.result.current.check(); });
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(hook.result.current.snapshot.received).toBe(2));
    await act(async () => { finish(ready); await pending; });
    expect(hook.result.current.snapshot.phase).toBe("ready");
  });
});
