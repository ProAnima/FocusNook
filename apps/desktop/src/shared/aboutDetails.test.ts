import { describe, expect, it } from "vitest";
import { aboutDetails, describePlatform } from "./aboutDetails";

describe("about details", () => {
  it("names the system without versions or device names", () => {
    expect(describePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131")).toBe("Windows");
    expect(describePlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36")).toBe("Android");
    expect(describePlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("Linux");
    expect(describePlatform("Something else")).toBe("unknown");
  });

  it("lists version, system and language for a support message", () => {
    expect(aboutDetails({ version: "0.1.22", platform: "Windows", locale: "ru" }))
      .toBe("FocusNook 0.1.22\nSystem: Windows\nLanguage: ru");
    expect(aboutDetails({ version: null, platform: "Android", locale: "en" })).toContain("FocusNook unknown");
  });
});
