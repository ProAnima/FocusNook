import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResetSettingsRow } from "./ResetSettingsRow";

const { resetPreferences, setAutostart, setMode, setPalette, setLocale } = vi.hoisted(() => ({
  resetPreferences: vi.fn(),
  setAutostart: vi.fn(),
  setMode: vi.fn(),
  setPalette: vi.fn(),
  setLocale: vi.fn(),
}));

vi.mock("../../shared/commands", () => ({
  commands: { settings: { resetPreferences, setAutostart } },
}));

vi.mock("../../shared/useTheme", () => ({
  useTheme: () => ({ mode: "sunset", effective: "sunset", setMode, palette: "graphite", setPalette }),
}));

vi.mock("../../shared/useLocale", async () => {
  const { translate } = await import("../../shared/translations");
  return { useLocale: () => ({ locale: "ru", t: (key: Parameters<typeof translate>[1]) => translate("ru", key), setLocale }) };
});

const languages = vi.spyOn(navigator, "languages", "get");

describe("ResetSettingsRow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPreferences.mockResolvedValue(undefined);
    setAutostart.mockResolvedValue(undefined);
    languages.mockReturnValue(["de-DE", "en-US"]);
  });

  afterEach(() => languages.mockReset());

  it("asks first and changes nothing when the question is cancelled", async () => {
    const user = userEvent.setup();
    render(<ResetSettingsRow isDesktop />);

    await user.click(screen.getByRole("button", { name: "Сбросить настройки…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Сбросить настройки?" });
    expect(dialog).toHaveTextContent("Задачи, заметки, напоминания и аккаунт останутся.");
    expect(screen.getByRole("button", { name: "Отмена" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Отмена" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(resetPreferences).not.toHaveBeenCalled();
  });

  it("puts the preferences back to the brand defaults once confirmed", async () => {
    const user = userEvent.setup();
    render(<ResetSettingsRow isDesktop />);

    await user.click(screen.getByRole("button", { name: "Сбросить настройки…" }));
    await user.click(screen.getByRole("button", { name: "Сбросить настройки" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Настройки сброшены.");
    expect(resetPreferences).toHaveBeenCalledOnce();
    expect(setAutostart).toHaveBeenCalledWith(false);
    expect(setMode).toHaveBeenCalledWith("system");
    expect(setPalette).toHaveBeenCalledWith("proanima");
    expect(setLocale).toHaveBeenCalledWith("de");
  });

  it("leaves autostart alone on the phone", async () => {
    const user = userEvent.setup();
    render(<ResetSettingsRow isDesktop={false} />);

    await user.click(screen.getByRole("button", { name: "Сбросить настройки…" }));
    await user.click(screen.getByRole("button", { name: "Сбросить настройки" }));

    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(setAutostart).not.toHaveBeenCalled();
  });

  it("reports a failure and keeps the live settings", async () => {
    resetPreferences.mockRejectedValue(new Error("store"));
    const user = userEvent.setup();
    render(<ResetSettingsRow isDesktop />);

    await user.click(screen.getByRole("button", { name: "Сбросить настройки…" }));
    await user.click(screen.getByRole("button", { name: "Сбросить настройки" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сбросить настройки");
    expect(setMode).not.toHaveBeenCalled();
    expect(setLocale).not.toHaveBeenCalled();
  });
});
