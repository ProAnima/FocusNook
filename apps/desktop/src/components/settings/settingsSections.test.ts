import { describe, expect, it } from "vitest";
import { SETTINGS_SECTIONS, settingsView, visibleSections } from "./settingsSections";

describe("settings sections", () => {
  it("keeps the studio order", () => {
    expect(SETTINGS_SECTIONS).toEqual([
      "general", "appearance", "notes", "agents", "hotkeys", "account", "updates", "privacy", "advanced", "about",
    ]);
  });

  it("lists Agents only on a desktop build with the MCP server", () => {
    expect(visibleSections({ isDesktop: true, agents: true })).toContain("agents");
    expect(visibleSections({ isDesktop: true })).not.toContain("agents");
    expect(visibleSections({ isDesktop: false, agents: true })).not.toContain("agents");
  });

  it("shows keyboard shortcuts on the desktop only", () => {
    expect(visibleSections({ isDesktop: true })).toContain("hotkeys");
    expect(visibleSections({ isDesktop: false })).not.toContain("hotkeys");
  });

  it("shows the list first in a narrow window and one section after a pick", () => {
    const visible = visibleSections({ isDesktop: true });
    expect(settingsView(null, false, visible)).toEqual({ showList: true, page: null });
    expect(settingsView("privacy", false, visible)).toEqual({ showList: false, page: "privacy" });
  });

  it("shows the list and the first section side by side in a wide window", () => {
    const visible = visibleSections({ isDesktop: true });
    expect(settingsView(null, true, visible)).toEqual({ showList: true, page: "general" });
    expect(settingsView("about", true, visible)).toEqual({ showList: true, page: "about" });
  });

  it("falls back when the picked section is hidden", () => {
    const visible = visibleSections({ isDesktop: false });
    expect(settingsView("hotkeys", false, visible)).toEqual({ showList: true, page: null });
    expect(settingsView("hotkeys", true, visible)).toEqual({ showList: true, page: "general" });
  });
});
