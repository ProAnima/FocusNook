import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AccountGate } from "./AccountGate";

function renderSetup(onExistingSignIn = vi.fn().mockResolvedValue(undefined)) {
  const profile = { id: "fresh", displayName: "Профиль", avatarColor: "#f2b463", email: null, accountConfigured: false };
  const onConfigure = vi.fn();
  render(<AccountGate accounts={[profile]} activeAccount={profile} setupRequired
    onConfigure={onConfigure} onCreate={vi.fn()} onSignIn={vi.fn()} onExistingSignIn={onExistingSignIn} />);
  return { onConfigure, onExistingSignIn };
}

async function enterExistingAccount() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Уже есть аккаунт — войти" }));
  await user.type(screen.getByLabelText("Email"), "existing@example.test");
  await user.type(screen.getByLabelText("Пароль"), "ExistingPass123");
  return user;
}

describe("existing account on first launch", () => {
  it("signs in directly without creating a local account first", async () => {
    const { onExistingSignIn, onConfigure } = renderSetup();
    const user = await enterExistingAccount();
    expect(screen.queryByLabelText("Имя")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Повторите пароль/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onExistingSignIn).toHaveBeenCalledExactlyOnceWith("existing@example.test", "ExistingPass123");
    expect(onConfigure).not.toHaveBeenCalled();
  });

  it("retains the fields after rejected credentials and supports retry", async () => {
    const signIn = vi.fn().mockRejectedValueOnce({ code: "invalidCredentials" }).mockResolvedValue(undefined);
    renderSetup(signIn);
    const user = await enterExistingAccount();
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Неверный email или пароль");
    expect(screen.getByLabelText("Email")).toHaveValue("existing@example.test");
    expect(screen.getByLabelText("Пароль")).toHaveValue("ExistingPass123");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  it("reports unavailable servers separately from wrong passwords", async () => {
    renderSetup(vi.fn().mockRejectedValue({ code: "unavailable" }));
    const user = await enterExistingAccount();
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось подключиться к серверу");
  });

  it.each([
    ["rateLimited", "Подождите 15 минут"],
    ["existingLocalData", "уже есть локальные данные"],
    ["accountResetRequired", "нужно создать заново"],
  ])("explains the %s recovery path", async (code, message) => {
    renderSetup(vi.fn().mockRejectedValue({ code }));
    const user = await enterExistingAccount();
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("accepts an existing password shorter than new-account policy", async () => {
    const { onExistingSignIn } = renderSetup();
    const user = await enterExistingAccount();
    await user.clear(screen.getByLabelText("Пароль"));
    await user.type(screen.getByLabelText("Пароль"), "Pass123");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onExistingSignIn).toHaveBeenCalledExactlyOnceWith("existing@example.test", "Pass123");
  });

  it("blocks duplicate submission and mode changes while authentication is pending", async () => {
    let finish!: () => void;
    const signIn = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    renderSetup(signIn);
    const user = await enterExistingAccount();
    await user.dblClick(screen.getByRole("button", { name: "Войти" }));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Входим…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Создать новый аккаунт" })).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled());
  });

  it("returns to account creation without attempting a login", async () => {
    const { onExistingSignIn } = renderSetup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Уже есть аккаунт — войти" }));
    await user.click(screen.getByRole("button", { name: "Создать новый аккаунт" }));
    expect(screen.getByLabelText("Имя")).toBeInTheDocument();
    expect(onExistingSignIn).not.toHaveBeenCalled();
  });
});
