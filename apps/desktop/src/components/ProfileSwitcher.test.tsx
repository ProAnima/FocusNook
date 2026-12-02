import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProfileSwitcher } from "./ProfileSwitcher";

const ACCOUNT = {
  id: "1",
  displayName: "Личный",
  avatarColor: "#f2b463",
  email: "me@example.test",
  accountConfigured: true,
};

describe("ProfileSwitcher", () => {
  it("shows the account identity and logs out", async () => {
    const onLogout = vi.fn();
    const user = userEvent.setup();
    render(<ProfileSwitcher account={ACCOUNT} onLogout={onLogout} />);

    const avatar = screen.getByRole("button", { name: "Личный" });
    expect(avatar).toHaveTextContent("Л");
    expect(avatar).toHaveAttribute("aria-expanded", "false");
    await user.click(avatar);

    expect(avatar).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("me@example.test")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /выйти/i }));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("closes the menu when clicking outside", async () => {
    const user = userEvent.setup();
    render(<div><ProfileSwitcher account={ACCOUNT} onLogout={vi.fn()} /><div data-testid="outside" /></div>);
    await user.click(screen.getByRole("button", { name: "Личный" }));
    expect(screen.getByText("me@example.test")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(screen.queryByText("me@example.test")).not.toBeInTheDocument();
  });

  it("identifies a local-only archive by its localized label in the avatar and menu", async () => {
    const user = userEvent.setup();
    const onLogout = vi.fn();
    render(<ProfileSwitcher account={{ ...ACCOUNT, displayName: "Старое имя", email: null, accountConfigured: false, localOnly: true }} onLogout={onLogout} />);
    const avatar = screen.getByRole("button", { name: "Локальные данные" });
    expect(avatar).toHaveAttribute("title", "Локальные данные");
    expect(avatar).toHaveTextContent("Л");
    await user.click(avatar);
    expect(screen.getByText("Локальные данные")).toBeInTheDocument();
    expect(screen.queryByText("Старое имя")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /выйти/i }));
    expect(onLogout).toHaveBeenCalledOnce();
  });
});
