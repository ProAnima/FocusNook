import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupChoice } from "./commands/settings";

const settings = vi.hoisted(() => ({
  getLocale: vi.fn(),
  setLocale: vi.fn(),
  readSetupChoice: vi.fn(),
  getSetupHandoff: vi.fn(),
  setSetupHandoff: vi.fn(),
}));

vi.mock("./commands", () => ({ commands: { settings } }));

import { freshSetupLocale, startupLocale } from "./startupLocale";

const CHOICE: SetupChoice = { locale: "de", writtenAt: 1766200000 };

describe("freshSetupLocale", () => {
  it("applies a choice once, and a later one again", () => {
    expect(freshSetupLocale(null, null)).toBeNull();
    expect(freshSetupLocale(CHOICE, null)).toBe("de");
    expect(freshSetupLocale(CHOICE, CHOICE.writtenAt)).toBeNull();
    expect(freshSetupLocale({ locale: "ja", writtenAt: CHOICE.writtenAt + 1 }, CHOICE.writtenAt)).toBe("ja");
  });

  it("ignores a language the app does not have", () => {
    expect(freshSetupLocale({ locale: "ar" as SetupChoice["locale"], writtenAt: 1 }, null)).toBeNull();
  });
});

describe("startupLocale", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    settings.getLocale.mockResolvedValue("ru");
    settings.getSetupHandoff.mockResolvedValue(null);
    settings.setLocale.mockResolvedValue(undefined);
    settings.setSetupHandoff.mockResolvedValue(undefined);
  });

  it("takes a new installer choice: recorded first, then saved as the language", async () => {
    settings.readSetupChoice.mockResolvedValue(CHOICE);
    const order: string[] = [];
    settings.setSetupHandoff.mockImplementation(async () => void order.push("handoff"));
    settings.setLocale.mockImplementation(async () => void order.push("locale"));

    await expect(startupLocale()).resolves.toBe("de");
    expect(settings.setSetupHandoff).toHaveBeenCalledWith(CHOICE.writtenAt);
    expect(settings.setLocale).toHaveBeenCalledWith("de");
    expect(order).toEqual(["handoff", "locale"]);
  });

  it("keeps the saved language when the choice was already taken", async () => {
    settings.readSetupChoice.mockResolvedValue(CHOICE);
    settings.getSetupHandoff.mockResolvedValue(CHOICE.writtenAt);

    await expect(startupLocale()).resolves.toBe("ru");
    expect(settings.setLocale).not.toHaveBeenCalled();
  });

  it("keeps the saved language without a choice or when it cannot be read", async () => {
    settings.readSetupChoice.mockResolvedValue(null);
    await expect(startupLocale()).resolves.toBe("ru");
    settings.readSetupChoice.mockRejectedValue(new Error("no command"));
    await expect(startupLocale()).resolves.toBe("ru");
    expect(settings.setSetupHandoff).not.toHaveBeenCalled();
  });

  it("starts in the system language until one is saved, without saving it", async () => {
    settings.readSetupChoice.mockResolvedValue(null);
    settings.getLocale.mockResolvedValue(null);
    await expect(startupLocale(() => "ko")).resolves.toBe("ko");
    expect(settings.setLocale).not.toHaveBeenCalled();

    settings.getLocale.mockResolvedValue("fr");
    await expect(startupLocale(() => "ko")).resolves.toBe("fr");
  });

  it("does not apply a choice it could not record", async () => {
    settings.readSetupChoice.mockResolvedValue(CHOICE);
    settings.setSetupHandoff.mockRejectedValue(new Error("store"));

    await expect(startupLocale()).rejects.toThrow("store");
    expect(settings.setLocale).not.toHaveBeenCalled();
  });
});
