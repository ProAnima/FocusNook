import { describe, expect, it } from "vitest";
import { applyThemeAttributes } from "./themeAttributes";

describe("applyThemeAttributes", () => {
  it("puts the brand product and mode on the root", () => {
    const root = document.createElement("html");
    applyThemeAttributes(root, "light");
    expect(root.getAttribute("data-product")).toBe("focusnook");
    expect(root.getAttribute("data-theme")).toBe("light");
    expect(root.hasAttribute("data-live-theme")).toBe(false);
  });

  it("maps a live theme to the dark mode and names it", () => {
    const root = document.createElement("html");
    applyThemeAttributes(root, "ocean");
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.getAttribute("data-live-theme")).toBe("ocean");
  });

  it("drops the live theme when switching back to a plain mode", () => {
    const root = document.createElement("html");
    const cleanup = applyThemeAttributes(root, "prism");
    cleanup();
    applyThemeAttributes(root, "dark");
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.hasAttribute("data-live-theme")).toBe(false);
  });
});
