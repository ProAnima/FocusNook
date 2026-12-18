import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { isSettingsShortcut, useSettingsShortcut } from "./useSettingsShortcut";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { key: ",", cancelable: true, ...init });

describe("settings shortcut", () => {
  it("is Ctrl+, or Cmd+, without other modifiers", () => {
    expect(isSettingsShortcut(key({ ctrlKey: true }))).toBe(true);
    expect(isSettingsShortcut(key({ metaKey: true }))).toBe(true);
    expect(isSettingsShortcut(key({}))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isSettingsShortcut(key({ ctrlKey: true, key: "." }))).toBe(false);
  });

  it("opens the settings and keeps the comma out of the focused field", () => {
    const onOpen = vi.fn();
    const { unmount } = renderHook(() => useSettingsShortcut(onOpen));
    const event = key({ ctrlKey: true });
    window.dispatchEvent(event);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    unmount();
    window.dispatchEvent(key({ ctrlKey: true }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
