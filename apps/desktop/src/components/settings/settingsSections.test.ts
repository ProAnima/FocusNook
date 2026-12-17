import { describe, expect, it } from "vitest";
import { SETTINGS_SECTIONS, settingsView, visibleSections } from "./settingsSections";

describe("settings sections", () => {
  it("keeps the studio order", () => {
    expect(SETTINGS_SECTIONS).toEqual([
      "general", "appearance", "notes", "hotkeys", "account", "updates", "privacy", "advanced", "about",
    ]);
  });

  it("hides keyboard shortcuts on the phone and without a registered shortcut", () => {
    expect(visibleSections({ isDesktop: true, hasShortcut: true })).toContain("hotkeys");
    expect(visibleSections({ isDesktop: true, hasShortcut: false })).not.toContain("hotkeys");
    expect(visibleSections({ isDesktop: false, hasShortcut: true })).not.toContain("hotkeys");
  });

  it("shows the list first in a narrow window and one section after a pick", () => {
    const visible = visibleSections({ isDesktop: true, hasShortcut: true });
    expect(settingsView(null, false, visible)).toEqual({ showList: true, page: null });
    expect(settingsView("privacy", false, visible)).toEqual({ showList: false, page: "privacy" });
  });

  it("shows the list and the first section side by side in a wide window", () => {
    const visible = visibleSections({ isDesktop: true, hasShortcut: false });
    expect(settingsView(null, true, visible)).toEqual({ showList: true, page: "general" });
    expect(settingsView("about", true, visible)).toEqual({ showList: true, page: "about" });
  });

  it("falls back when the picked section is hidden", () => {
    const visible = visibleSections({ isDesktop: false, hasShortcut: false });
    expect(settingsView("hotkeys", false, visible)).toEqual({ showList: true, page: null });
    expect(settingsView("hotkeys", true, visible)).toEqual({ showList: true, page: "general" });
  });
});
