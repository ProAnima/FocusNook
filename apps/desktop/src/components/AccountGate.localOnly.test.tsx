import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AccountGate } from "./AccountGate";

vi.mock("../shared/useLocale", () => ({ useLocale: () => ({ t: (key: string) => ({
  "account.choose": "Выберите аккаунт", "account.password": "Пароль",
  "account.signIn": "Войти", "account.localOnly": "Локальные данные",
})[key] ?? key }) }));

describe("AccountGate local vault selection", () => {
  it("lists the preserved vault with its local subtitle and requires a password on the usual sign-in path", async () => {
    const remote = { id: "remote", displayName: "Аккаунт", avatarColor: "#336699", email: "account@example.test", accountConfigured: true };
    const archive = { ...remote, id: "archive", displayName: "Сохранённые данные", email: null, accountConfigured: false, localOnly: true };
    const unused = { ...archive, id: "unused", displayName: "Не настроен", localOnly: false };
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    const onConfigure = vi.fn();
    const onCreate = vi.fn();
    const user = userEvent.setup();
    render(<AccountGate accounts={[remote, archive, unused]} activeAccount={remote} setupRequired={false}
      onSignIn={onSignIn} onConfigure={onConfigure} onCreate={onCreate} onExistingSignIn={vi.fn()} />);

    const localVault = screen.getByRole("radio", { name: /Сохранённые данные.*Локальные данные/ });
    expect(screen.queryByRole("radio", { name: /Не настроен/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    await user.click(localVault);
    expect(localVault).toHaveAttribute("aria-checked", "true");
    const password = screen.getByLabelText("Пароль");
    expect(password).toBeRequired();
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSignIn).not.toHaveBeenCalled();
    await user.type(password, "AuthenticatedPass123");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSignIn).toHaveBeenCalledExactlyOnceWith("archive", "AuthenticatedPass123");
    expect(onConfigure).not.toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });
});
