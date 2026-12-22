import { describe, expect, it } from "vitest";
import { LOCALES } from "../translations";
import { TOUR_STRINGS, tourRu } from "../translations/tour";
import { cardPlacement, stepTarget, TOUR_STEPS, visibleSteps } from "./tourSteps";

const DESKTOP = new Set(["day", "add", "tab-notes", "tab-reminders", "zen", "pin", "settings"]);
const PHONE = new Set(["day", "add", "tab-notes", "tab-reminders", "tab-settings"]);

describe("first-run tour steps", () => {
  it("has at least six steps on the desktop and on the phone (set-first-run)", () => {
    const desktop = visibleSteps(TOUR_STEPS, (id) => DESKTOP.has(id));
    const phone = visibleSteps(TOUR_STEPS, (id) => PHONE.has(id));
    expect(desktop.map((step) => step.id)).toEqual(["day", "add", "notes", "reminders", "zen", "pin", "settings", "privacy"]);
    expect(phone.map((step) => step.id)).toEqual(["day", "add", "notes", "reminders", "settings", "privacy"]);
  });

  it("ends on the privacy card in the middle", () => {
    const last = TOUR_STEPS[TOUR_STEPS.length - 1];
    expect(last.id).toBe("privacy");
    expect(stepTarget(last, () => true)).toBeNull();
  });

  it("points at the settings gear on the desktop and the settings tab on the phone", () => {
    const settings = TOUR_STEPS.find((step) => step.id === "settings")!;
    expect(stepTarget(settings, (id) => DESKTOP.has(id))).toBe("settings");
    expect(stepTarget(settings, (id) => PHONE.has(id))).toBe("tab-settings");
  });

  it("keeps the card off the part it describes", () => {
    expect(cardPlacement(null, 600)).toBe("center");
    expect(cardPlacement({ top: 40, bottom: 80 }, 600)).toBe("below");
    expect(cardPlacement({ top: 520, bottom: 560 }, 600)).toBe("above");
  });
});

describe("tour strings", () => {
  it.each(LOCALES)("%s has every tour string", (locale) => {
    const strings = TOUR_STRINGS[locale];
    expect(Object.keys(strings).sort()).toEqual(Object.keys(tourRu).sort());
    for (const [key, value] of Object.entries(strings)) {
      expect(value.trim(), `${locale}:${key}`).not.toBe("");
      expect(value, `${locale}:${key}`).not.toContain("...");
    }
  });

  it("has translated texts, not English, outside en", () => {
    for (const locale of LOCALES.filter((l) => l !== "en")) {
      for (const [key, value] of Object.entries(TOUR_STRINGS[locale])) {
        // Titles may be the same word ("Notes" in French) or a name ("Zen Mode").
        if (key.endsWith("Title")) continue;
        expect(value, `${locale}:${key}`).not.toBe(TOUR_STRINGS.en[key as keyof typeof tourRu]);
      }
    }
  });
});
