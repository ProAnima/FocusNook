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

  it("sets a non-default palette for the plain modes only", () => {
    const root = document.createElement("html");
    applyThemeAttributes(root, "light", "graphite");
    expect(root.getAttribute("data-palette")).toBe("graphite");
    applyThemeAttributes(root, "light", "proanima");
    expect(root.hasAttribute("data-palette")).toBe(false);
    // The palette rules would override a live theme's surfaces.
    applyThemeAttributes(root, "aurora", "graphite");
    expect(root.hasAttribute("data-palette")).toBe(false);
  });

  it("copies the theme canvas into the theme-color meta tag", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    root.style.setProperty("--pa-canvas", "#121214");
    applyThemeAttributes(root, "dark");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#121214");
    root.remove();
  });
});
