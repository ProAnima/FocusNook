import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotesView } from "./NotesView";

const {
  list,
  listGroups,
  createGroup,
  create,
  createAudio,
  getAudio,
  moveToGroup,
  updateNote,
  deleteNote,
  getMicrophoneDeviceId,
  setMicrophoneDeviceId,
  getNoteFolderSort,
  setNoteFolderSort,
} = vi.hoisted(() => ({
  list: vi.fn(),
  listGroups: vi.fn(),
  createGroup: vi.fn(),
  create: vi.fn(),
  createAudio: vi.fn(),
  getAudio: vi.fn(),
  moveToGroup: vi.fn(),
  updateNote: vi.fn(),
  deleteNote: vi.fn(),
  getMicrophoneDeviceId: vi.fn(),
  setMicrophoneDeviceId: vi.fn(),
  getNoteFolderSort: vi.fn(),
  setNoteFolderSort: vi.fn(),
}));

vi.mock("../shared/commands", () => ({
  commands: {
    notes: { list, listGroups, createGroup, create, createAudio, getAudio, moveToGroup, update: updateNote, delete: deleteNote },
    settings: { getMicrophoneDeviceId, setMicrophoneDeviceId, getNoteFolderSort, setNoteFolderSort },
    serverSync: { onCompleted: vi.fn().mockResolvedValue(() => {}) },
    mcp: { onChanged: vi.fn().mockResolvedValue(() => {}) },
  },
}));

class FakeMediaRecorder {
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: MediaStream) {}
  start() {}
  stop() {
    this.ondataavailable?.({ data: new Blob(["fake-audio"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

function note(overrides = {}) {
  return { id: "1", title: null, body: "Идея", kind: "text", audioPath: null, groupId: null, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue([]);
  listGroups.mockResolvedValue([]);
  getMicrophoneDeviceId.mockResolvedValue(null);
  setMicrophoneDeviceId.mockResolvedValue(undefined);
  getNoteFolderSort.mockResolvedValue("recent");
  setNoteFolderSort.mockResolvedValue(undefined);
  URL.createObjectURL = vi.fn(() => "blob:mock-url");
  URL.revokeObjectURL = vi.fn();
});

async function openFolders() {
  await screen.findByTitle("Все");
}

describe("NotesView", () => {
  it("loads and shows persisted notes", async () => {
    list.mockResolvedValue([note({ body: "Идея для раздела 14" })]);
    render(<NotesView />);

    expect(await screen.findByText("Идея для раздела 14")).toBeInTheDocument();
  });

  it("expands the full note inline and collapses with Escape", async () => {
    const body = "Очень длинный текст заметки, который не должен оставаться обрезанным";
    list.mockResolvedValue([note({ body })]);
    const user = userEvent.setup();
    render(<NotesView />);

    await user.click(await screen.findByRole("button", { name: body }));

    expect(screen.getByRole("button", { name: "Свернуть заметку" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(body)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: body })).toHaveAttribute("aria-expanded", "false");
  });

  it("shows an empty state when there are no notes", async () => {
    render(<NotesView />);

    expect(await screen.findByText("Пока нет заметок")).toBeInTheDocument();
  });

  it("adds a note through the quick-add form in the active folder", async () => {
    listGroups.mockResolvedValue([{ id: "g1", name: "Проект" }]);
    create.mockResolvedValue(note({ id: "2", body: "Новая заметка", groupId: "g1" }));
    const user = userEvent.setup();
    render(<NotesView />);

    await openFolders();
    await user.click(await screen.findByTitle("Проект"));
    await user.type(screen.getByPlaceholderText("Новая заметка..."), "Новая заметка{Enter}");

    expect(create).toHaveBeenCalledWith("Новая заметка", "g1");
    expect(await screen.findByText("Новая заметка")).toBeInTheDocument();
  });

  it("creates a folder from the folder composer", async () => {
    createGroup.mockResolvedValue({ id: "g1", name: "Идеи" });
    const user = userEvent.setup();
    render(<NotesView />);

    await openFolders();
    await user.click(await screen.findByTitle("Создать папку"));
    await user.type(await screen.findByPlaceholderText("Новая папка..."), "Идеи{Enter}");

    expect(createGroup).toHaveBeenCalledWith("Идеи");
    expect(await screen.findByTitle("Идеи")).toBeInTheDocument();
  });

  it("selects folders through the mobile bottom sheet", async () => {
    listGroups.mockResolvedValue([{ id: "g1", name: "Мобильное" }]);
    create.mockResolvedValue(note({ id: "2", body: "Заметка с телефона", groupId: "g1" }));
    const user = userEvent.setup();
    render(<NotesView isDesktop={false} />);

    await user.click(await screen.findByRole("button", { name: "Папки" }));
    await user.click(await screen.findByRole("button", { name: /Мобильное/ }));
    await user.type(screen.getByPlaceholderText("Новая заметка..."), "Заметка с телефона{Enter}");

    expect(create).toHaveBeenCalledWith("Заметка с телефона", "g1");
  });

  it("closes the mobile folder sheet with escape", async () => {
    const user = userEvent.setup();
    render(<NotesView isDesktop={false} />);

    await user.click(await screen.findByRole("button", { name: "Папки" }));
    expect(screen.getByRole("dialog", { name: "Папки" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Папки" })).not.toBeInTheDocument());
    expect(document.body.style.overflow).toBe("");
  });

  it("keeps the folder sheet open on a tap beside it while a folder name is typed, and asks on escape", async () => {
    const user = userEvent.setup();
    render(<NotesView isDesktop={false} />);

    await user.click(await screen.findByRole("button", { name: "Папки" }));
    const sheet = screen.getByRole("dialog", { name: "Папки" });
    await user.click(within(sheet).getByRole("button", { name: "Создать папку" }));
    await user.type(screen.getByPlaceholderText("Новая папка..."), "Черновик");
    await user.click(sheet.parentElement as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Папки" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog", { name: "Закрыть без сохранения?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Продолжить ввод" }));
    expect(screen.getByPlaceholderText("Новая папка...")).toHaveValue("Черновик");

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Закрыть без сохранения" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Папки" })).not.toBeInTheDocument());
  });

  it("moves a note to a folder with drag and drop", async () => {
    list.mockResolvedValue([note({ id: "n1", body: "Перетащи меня" })]);
    listGroups.mockResolvedValue([{ id: "g1", name: "Архив" }]);
    moveToGroup.mockResolvedValue(note({ id: "n1", body: "Перетащи меня", groupId: "g1" }));
    render(<NotesView />);

    await screen.findByText("Перетащи меня");
    await openFolders();
    const folder = await screen.findByTitle("Архив");
    const dataTransfer = {
      data: "",
      effectAllowed: "",
      setData(_type: string, value: string) {
        this.data = value;
      },
      getData() {
        return this.data;
      },
    };

    fireEvent.dragStart(screen.getByTitle("Перетащить в папку"), { dataTransfer });
    fireEvent.drop(folder.closest("button")!, { dataTransfer });

    await waitFor(() => expect(moveToGroup).toHaveBeenCalledWith("n1", "g1"));
  });

  it("renders the folder menu in a portal outside the clipped note list", async () => {
    list.mockResolvedValue([note({ id: "n1", body: "В папку" })]);
    listGroups.mockResolvedValue([{ id: "g1", name: "Архив" }]);
    moveToGroup.mockResolvedValue(note({ id: "n1", body: "В папку", groupId: "g1" }));
    const user = userEvent.setup();
    render(<NotesView />);

    await screen.findByText("В папку");
    await user.click(screen.getByTitle("Переместить в папку"));
    const menu = screen.getByRole("menu", { name: "Переместить в папку" });

    expect(menu.closest(".note-list")).toBeNull();
    await user.click(within(menu).getByRole("menuitem", { name: "Архив" }));
    expect(moveToGroup).toHaveBeenCalledWith("n1", "g1");
  });

  it("keeps shift-enter as a line break in the note composer", async () => {
    create.mockResolvedValue(note({ id: "2", body: "Первая\nВторая" }));
    const user = userEvent.setup();
    render(<NotesView />);

    const composer = await screen.findByPlaceholderText("Новая заметка...");
    await user.type(composer, "Первая{Shift>}{Enter}{/Shift}Вторая{Enter}");

    expect(create).toHaveBeenCalledWith("Первая\nВторая", null);
  });

  it("edits a text note inline", async () => {
    list.mockResolvedValue([note({ id: "n1", body: "Черновик" })]);
    updateNote.mockResolvedValue(note({ id: "n1", body: "Готовая мысль" }));
    const user = userEvent.setup();
    render(<NotesView />);

    await screen.findByText("Черновик");
    await user.click(screen.getByTitle("Редактировать"));
    const editor = document.querySelector(".note-editor textarea") as HTMLTextAreaElement;
    await user.clear(editor);
    await user.type(editor, "Готовая мысль");
    await user.click(screen.getByTitle("Сохранить"));

    expect(updateNote).toHaveBeenCalledWith("n1", "Готовая мысль");
    expect(await screen.findByText("Готовая мысль")).toBeInTheDocument();
  });

  it("removes a note from the list when deleted", async () => {
    list.mockResolvedValue([note({ body: "Удали меня" })]);
    deleteNote.mockResolvedValue(undefined);
    render(<NotesView />);

    await screen.findByText("Удали меня");
    vi.useFakeTimers();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Удалить" }), { button: 0, pointerId: 1 });
    await act(async () => {
      vi.advanceTimersByTime(950);
    });
    vi.useRealTimers();

    expect(deleteNote).toHaveBeenCalledWith("1");
    expect(screen.queryByText("Удали меня")).not.toBeInTheDocument();
  });

  it("disables note dragging on mobile so a delete hold stays on the button", async () => {
    list.mockResolvedValue([note({ body: "Мобильная заметка" })]);
    deleteNote.mockResolvedValue(undefined);
    render(<NotesView isDesktop={false} />);

    const body = await screen.findByText("Мобильная заметка");
    expect(body.closest(".note-item")).not.toHaveAttribute("draggable");
    expect(screen.queryByTitle("Перетащить в папку")).not.toBeInTheDocument();

    vi.useFakeTimers();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Удалить" }), { button: 0, pointerId: 1 });
    await act(async () => {
      vi.advanceTimersByTime(950);
    });
    vi.useRealTimers();

    expect(deleteNote).toHaveBeenCalledWith("1");
  });

  it("renders an audio player for audio notes", async () => {
    list.mockResolvedValue([note({ body: "", kind: "audio", audioPath: "1.webm" })]);
    getAudio.mockResolvedValue("ZmFrZS1hdWRpbw==");
    const { container } = render(<NotesView />);

    await waitFor(() => expect(getAudio).toHaveBeenCalledWith("1"));
    expect(container.querySelector("audio")).toBeInTheDocument();
  });

  it("shows an audio error with a working retry instead of loading forever", async () => {
    list.mockResolvedValue([note({ body: "", kind: "audio", audioPath: "1.webm" })]);
    getAudio.mockRejectedValueOnce(new Error("missing blob")).mockResolvedValueOnce("ZmFrZS1hdWRpbw==");
    const user = userEvent.setup();
    const { container } = render(<NotesView />);

    const retry = await screen.findByTitle("Повторить загрузку аудио");
    await user.click(retry);

    await waitFor(() => expect(getAudio).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(container.querySelector("audio")).toBeInTheDocument());
  });

  it("stops showing audio loading when the native request hangs", async () => {
    vi.useFakeTimers();
    list.mockResolvedValue([note({ body: "", kind: "audio", audioPath: "1.webm" })]);
    getAudio.mockReturnValue(new Promise(() => {}));
    render(<NotesView />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });

    expect(screen.getByTitle("Повторить загрузку аудио")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("shows an error when the microphone is unavailable", async () => {
    const user = userEvent.setup();
    render(<NotesView />);

    await screen.findByText("Пока нет заметок");
    await user.click(screen.getByTitle("Записать голосовую заметку"));

    expect(await screen.findByText("Микрофон недоступен")).toBeInTheDocument();
  });

  it("records and adds an audio note", async () => {
    createAudio.mockResolvedValue(note({ id: "3", body: "", kind: "audio", audioPath: "3.webm" }));
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [] }) },
      configurable: true,
    });

    const user = userEvent.setup();
    render(<NotesView />);
    await screen.findByText("Пока нет заметок");

    await user.click(screen.getByTitle("Записать голосовую заметку"));
    await user.click(await screen.findByTitle("Остановить запись"));

    await waitFor(() => expect(createAudio).toHaveBeenCalledWith(expect.any(String), null));
  });
});
