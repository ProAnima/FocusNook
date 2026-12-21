import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const { version, openUrl, openPrivacy } = vi.hoisted(() => ({
  version: vi.fn(),
  openUrl: vi.fn().mockResolvedValue(undefined),
  openPrivacy: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./commands", () => ({
  commands: { app: { version, openUrl }, legal: { openPrivacy } },
}));

import { useAbout } from "./useAbout";

describe("useAbout", () => {
  beforeEach(() => {
    version.mockReset();
    openUrl.mockClear();
  });

  it("loads the app version", async () => {
    version.mockResolvedValue("0.1.22");
    const { result } = renderHook(() => useAbout());
    await waitFor(() => expect(result.current.version).toBe("0.1.22"));
  });

  it("copies version, system and language and reports the result", async () => {
    version.mockResolvedValue("0.1.22");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { result } = renderHook(() => useAbout());
    await waitFor(() => expect(result.current.version).toBe("0.1.22"));
    await act(() => result.current.copyDetails());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("FocusNook 0.1.22"));
    expect(result.current.copyState).toBe("copied");
  });

  it("says so when the clipboard refuses", async () => {
    version.mockRejectedValue(new Error("no tauri"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true,
    });
    const { result } = renderHook(() => useAbout());
    await act(() => result.current.copyDetails());
    expect(result.current.copyState).toBe("failed");
  });

  it("opens the product page in the interface language", () => {
    version.mockResolvedValue("0.1.22");
    const { result } = renderHook(() => useAbout());
    result.current.openSite();
    expect(openUrl).toHaveBeenCalledWith("https://proanima.net/ru/products/focusnook/");
  });

  it("opens the studio's legal page in the interface language", () => {
    version.mockResolvedValue("0.1.22");
    const { result } = renderHook(() => useAbout());
    result.current.openLegal();
    expect(openUrl).toHaveBeenCalledWith("https://proanima.net/ru/terms/");
  });
});
