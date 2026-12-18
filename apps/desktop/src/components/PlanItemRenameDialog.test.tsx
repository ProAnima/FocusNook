import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlanItemRenameDialog } from "./PlanItemRenameDialog";
import type { PlanItem } from "../shared/commands";

const item: PlanItem = { id: "test", title: "Old", status: "open", planDate: "2026-10-12", progressPercent: null, isLongRunning: false };
describe("PlanItemRenameDialog", () => {
  it("prefills, trims and saves a title", async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue({ ...item, title: "New" });
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={save} onClose={close} />);
    const input = screen.getByRole("textbox", { name: "Переименовать" });
    expect(input).toHaveValue("Old");
    await user.clear(input);
    expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
    await user.type(input, "  New  ");
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(save).toHaveBeenCalledWith("test", "New");
    expect(close).toHaveBeenCalledOnce();
  });
  it("keeps the draft when saving fails and allows retry", async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(null);
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={save} onClose={close} />);
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("Old");
  });
  it("opens as a modal dialog that a click beside it does not close", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={vi.fn()} onClose={close} />);
    const dialog = screen.getByRole("dialog", { name: "Переименовать" });
    expect(dialog).toHaveAttribute("open");
    await user.click(dialog);
    await user.click(document.body);
    expect(close).not.toHaveBeenCalled();
  });
  it("closes on Escape at once while the title is unchanged", () => {
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={vi.fn()} onClose={close} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });
  it("asks before Escape or the cross throws a typed title away", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={vi.fn()} onClose={close} />);
    await user.type(screen.getByRole("textbox"), " edited");
    await user.keyboard("{Escape}");
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: "Закрыть без сохранения?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Продолжить ввод" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Old edited");
    await user.click(screen.getByRole("button", { name: "Закрыть" }));
    await user.click(screen.getByRole("button", { name: "Закрыть без сохранения" }));
    expect(close).toHaveBeenCalledOnce();
  });
  it("closes at once with its own Cancel button, even with a typed title", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<PlanItemRenameDialog item={item} onSave={vi.fn()} onClose={close} />);
    await user.type(screen.getByRole("textbox"), " edited");
    await user.click(screen.getByRole("button", { name: "Отмена" }));
    expect(close).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
