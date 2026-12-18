import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpStatus } from "../../shared/commands/mcp";
import { McpSection } from "./McpSection";

const status = vi.fn<() => Promise<McpStatus>>();
const setPermission = vi.fn<(area: string, allowed: boolean) => Promise<McpStatus>>();
const undo = vi.fn<(seq: number) => Promise<McpStatus>>();

vi.mock("../../shared/commands", () => ({
  commands: {
    mcp: {
      status: () => status(),
      setPermission: (area: string, allowed: boolean) => setPermission(area, allowed),
      undo: (seq: number) => undo(seq),
      onChanged: () => Promise.resolve(() => {}),
    },
  },
}));

function snapshot(patch: Partial<McpStatus> = {}): McpStatus {
  return {
    available: true,
    allowPlanItems: false,
    allowNotes: false,
    allowReminders: false,
    bridgePath: "C:\\FocusNook\\focusnook-mcp.exe",
    journal: [],
    ...patch,
  };
}

describe("McpSection", () => {
  beforeEach(() => {
    status.mockReset();
    setPermission.mockReset();
    undo.mockReset();
  });

  it("renders nothing in builds without the mcp feature", async () => {
    status.mockResolvedValue(snapshot({ available: false }));
    const { container } = render(<McpSection />);
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("starts read-only and shows how to connect Claude Code", async () => {
    status.mockResolvedValue(snapshot());
    render(<McpSection />);
    const toggle = await screen.findByRole("switch", { name: "Разрешить добавлять задачи" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('claude mcp add focusnook -- "C:\\FocusNook\\focusnook-mcp.exe"')).toBeInTheDocument();
    expect(screen.getByText("Агенты пока ничего не добавили.")).toBeInTheDocument();
  });

  it("copies the Claude Code command and says it did", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    status.mockResolvedValue(snapshot());
    render(<McpSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Скопировать: Команда для Claude Code" }));
    expect(writeText).toHaveBeenCalledWith('claude mcp add focusnook -- "C:\\FocusNook\\focusnook-mcp.exe"');
    expect(await screen.findByRole("status")).toHaveTextContent("Скопировано");
  });

  it("says what to do when the bridge is missing", async () => {
    status.mockResolvedValue(snapshot({ bridgePath: null }));
    render(<McpSection />);
    expect(await screen.findByText(/Переустановите FocusNook/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Скопировать/ })).not.toBeInTheDocument();
  });

  it("turns a switch on and rolls it back when saving fails", async () => {
    status.mockResolvedValue(snapshot());
    setPermission.mockResolvedValueOnce(snapshot({ allowNotes: true }));
    render(<McpSection />);
    const notes = await screen.findByRole("switch", { name: "Разрешить добавлять заметки" });
    fireEvent.click(notes);
    expect(setPermission).toHaveBeenCalledWith("notes", true);
    await waitFor(() => expect(notes).toBeChecked());

    setPermission.mockRejectedValueOnce(new Error("db"));
    const reminders = screen.getByRole("switch", { name: "Разрешить добавлять напоминания" });
    fireEvent.click(reminders);
    await screen.findByRole("alert");
    expect(reminders).not.toBeChecked();
  });

  it("lists what agents added and undoes an entry", async () => {
    const entry = {
      seq: 7,
      kind: "plan_item" as const,
      entityId: "id-1",
      client: "claude-code",
      createdAtMillis: Date.UTC(2026, 11, 15, 9, 0),
      undone: false,
      title: "Проверить выкладку",
    };
    status.mockResolvedValue(snapshot({ allowPlanItems: true, journal: [entry] }));
    undo.mockResolvedValue(snapshot({ allowPlanItems: true, journal: [{ ...entry, undone: true }] }));
    render(<McpSection />);
    expect(await screen.findByText("Проверить выкладку")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Отменить: Проверить выкладку" }));
    expect(undo).toHaveBeenCalledWith(7);
    expect(await screen.findByText("Отменено")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Отменить/ })).not.toBeInTheDocument();
  });
});
