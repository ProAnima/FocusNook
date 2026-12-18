import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Note } from "../shared/commands";
import { NotesView } from "./NotesView";

const api = vi.hoisted(() => ({
  list: vi.fn(), listGroups: vi.fn(), update: vi.fn(), delete: vi.fn(), create: vi.fn(),
}));
vi.mock("../shared/commands", () => ({
  commands: {
    notes: api,
    settings: { getMicrophoneDeviceId: vi.fn().mockResolvedValue(null), getNoteFolderSort: vi.fn().mockResolvedValue("recent") },
    serverSync: { onCompleted: vi.fn().mockResolvedValue(() => {}) },
    mcp: { onChanged: vi.fn().mockResolvedValue(() => {}) },
  },
}));

function note(id = "n1", body = "Первая строка"): Note {
  return { id, title: null, body, kind: "text", audioPath: null, groupId: null };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
async function startEditing(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Редактировать" }));
  return screen.getByRole("textbox", { name: "Текст заметки" });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue([note()]);
  api.listGroups.mockResolvedValue([]);
  api.delete.mockResolvedValue(undefined);
});

describe("note editing and keyboard actions", () => {
  it.each([true, false])("expands and collapses long text with the keyboard (desktop=%s)", async (isDesktop) => {
    const body = "ДлиннаяСтрокаБезПробелов".repeat(40);
    const title = "Длинное название ".repeat(30);
    api.list.mockResolvedValue([{ ...note("n1", body), title }]);
    const user = userEvent.setup();
    render(<NotesView isDesktop={isDesktop} />);
    const toggle = await screen.findByRole("button", { name: "Развернуть заметку" });
    expect(screen.getByText(title.trim())).toBeInTheDocument();
    expect(screen.getByRole("button", { name: body })).toHaveAttribute("aria-expanded", "false");
    toggle.focus();
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toHaveTextContent(body);
    expect(screen.queryByRole("button", { name: body })).not.toBeInTheDocument();
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it.each(["Control", "Meta"])("appends multiline text and saves with %s+Enter, retaining expanded view and focus", async (modifier) => {
    const body = "Первая строка\nВторая строка";
    api.update.mockResolvedValue(note("n1", body));
    const user = userEvent.setup();
    render(<NotesView />);
    await user.click(await screen.findByRole("button", { name: "Развернуть заметку" }));
    const editor = await startEditing(user);
    expect(editor).toHaveFocus();
    await user.keyboard("{End}{Enter}Вторая строка");
    expect(api.update).not.toHaveBeenCalled();
    await user.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
    expect(api.update).toHaveBeenCalledExactlyOnceWith("n1", body);
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Текст заметки" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Свернуть заметку" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Свернуть заметку" })).toHaveAttribute("aria-expanded", "true");
  });

  it("cancels edits with Escape, keeps original text, and returns focus", async () => {
    const user = userEvent.setup();
    render(<NotesView />);
    const editor = await startEditing(user);
    await user.type(editor, " лишнее{Escape}");
    expect(api.update).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Текст заметки" })).not.toBeInTheDocument();
    expect(screen.getByText("Первая строка")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Свернуть заметку" })).toHaveFocus();
  });

  it("retains the draft after a failed save, blocks duplicate submissions, and retries", async () => {
    const request = deferred<Note>();
    api.update.mockReturnValueOnce(request.promise).mockResolvedValueOnce(note("n1", "Первая строка дополнение"));
    const user = userEvent.setup();
    render(<NotesView />);
    const editor = await startEditing(user);
    await user.type(editor, " дополнение");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(editor).toBeInTheDocument();
    expect(editor).toBeDisabled();
    expect(screen.getByRole("button", { name: "Отмена" })).toBeDisabled();
    fireEvent.submit(editor.closest("form")!);
    expect(api.update).toHaveBeenCalledTimes(1);
    await act(async () => request.reject(new Error("save failed")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось сохранить заметку");
    expect(editor).toBeEnabled();
    expect(editor).toHaveValue("Первая строка дополнение");
    expect(editor).toHaveFocus();
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Текст заметки" })).not.toBeInTheDocument());
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Первая строка дополнение")).toBeInTheDocument();
  });

  it("does not save empty or unchanged content through shortcuts", async () => {
    const user = userEvent.setup();
    render(<NotesView />);
    const editor = await startEditing(user);
    await user.keyboard("{Control>}{Enter}{/Control}");
    await user.clear(editor);
    await user.type(editor, "   ");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(api.update).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  });

  it("ignores IME Enter in both the editor and composer", async () => {
    const user = userEvent.setup();
    render(<NotesView />);
    const editor = await startEditing(user);
    await user.type(editor, "漢字");
    fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true, isComposing: true });
    const composer = screen.getByRole("textbox", { name: "Новая заметка..." });
    await user.type(composer, "漢字");
    fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
    expect(api.update).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it.each(["{Enter}", " "])("deletes by keyboard %s and focuses the next note", async (key) => {
    api.list.mockResolvedValue([note(), note("n2", "Вторая заметка")]);
    const user = userEvent.setup();
    render(<NotesView />);
    const row = (await screen.findByText("Первая строка")).closest("li")!;
    within(row).getByRole("button", { name: "Удалить" }).focus();
    await user.keyboard(key);
    expect(api.delete).toHaveBeenCalledExactlyOnceWith("n1");
    expect(screen.queryByText("Первая строка")).not.toBeInTheDocument();
    expect(screen.getByText("Вторая заметка").closest("li")).toContainElement(document.activeElement as HTMLElement);
  });

  it("restores a failed deletion without losing a newly created note", async () => {
    const request = deferred<void>();
    api.delete.mockReturnValueOnce(request.promise);
    api.create.mockResolvedValue(note("new", "Новая мысль"));
    const user = userEvent.setup();
    render(<NotesView />);
    (await screen.findByRole("button", { name: "Удалить" })).focus();
    await user.keyboard("{Enter}");
    const composer = screen.getByRole("textbox", { name: "Новая заметка..." });
    expect(composer).toHaveFocus();
    await user.type(composer, "Новая мысль{Enter}");
    await screen.findByText("Новая мысль");
    await act(async () => request.reject(new Error("delete failed")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось удалить заметку");
    expect(screen.getByText("Первая строка")).toBeInTheDocument();
    expect(screen.getByText("Новая мысль")).toBeInTheDocument();
  });

  it("keeps a new-note draft after creation fails and retries with the same text", async () => {
    api.create.mockRejectedValueOnce(new Error("create failed")).mockResolvedValueOnce(note("new", "Не потерять"));
    const user = userEvent.setup();
    render(<NotesView />);
    const composer = await screen.findByRole("textbox", { name: "Новая заметка..." });
    await user.type(composer, "Не потерять{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось создать заметку");
    expect(composer).toHaveValue("Не потерять");
    await user.click(screen.getByRole("button", { name: "Добавить заметку" }));
    await waitFor(() => expect(composer).toHaveValue(""));
    expect(screen.getByText("Не потерять")).toBeInTheDocument();
    expect(api.create).toHaveBeenNthCalledWith(2, "Не потерять", null);
  });
});
