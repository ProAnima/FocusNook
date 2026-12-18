import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Note } from "./commands";
import { useNotes } from "./useNotes";

const api = vi.hoisted(() => ({
  list: vi.fn(), listGroups: vi.fn(), update: vi.fn(), delete: vi.fn(), create: vi.fn(), moveToGroup: vi.fn(),
}));
vi.mock("./commands", () => ({
  commands: {
    notes: api,
    serverSync: { onCompleted: vi.fn().mockResolvedValue(() => {}) },
    mcp: { onChanged: vi.fn().mockResolvedValue(() => {}) },
  },
}));

function note(id = "n1", body = "Original", groupId: string | null = null): Note {
  return { id, body, groupId, title: null, kind: "text", audioPath: null };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue([note(), note("n2", "Second")]);
  api.listGroups.mockResolvedValue([]);
});

describe("useNotes concurrent mutations", () => {
  it.each([true, false])("preserves a concurrent folder move when saving finishes (success=%s)", async (success) => {
    const request = deferred<Note>();
    api.update.mockReturnValue(request.promise);
    api.moveToGroup.mockResolvedValue(note("n1", "Original", "g1"));
    const { result } = renderHook(() => useNotes());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let saved!: Promise<boolean>;
    act(() => { saved = result.current.updateNote("n1", "Draft"); });
    await act(async () => { await result.current.moveNoteToGroup("n1", "g1"); });
    expect(result.current.notes[0]).toMatchObject({ body: "Draft", groupId: "g1" });
    await act(async () => {
      if (success) request.resolve(note("n1", "Draft"));
      else request.reject(new Error("save failed"));
      expect(await saved).toBe(success);
    });
    expect(result.current.notes[0]).toMatchObject({ body: success ? "Draft" : "Original", groupId: "g1" });
  });

  it("does not discard a new note or another note's edit when saving fails", async () => {
    const request = deferred<Note>();
    api.update.mockReturnValueOnce(request.promise).mockResolvedValueOnce(note("n2", "Second edited"));
    api.create.mockResolvedValue(note("new", "New"));
    const { result } = renderHook(() => useNotes());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let saved!: Promise<boolean>;
    act(() => { saved = result.current.updateNote("n1", "Draft"); });
    await act(async () => {
      await result.current.addNote("New", null);
      await result.current.updateNote("n2", "Second edited");
    });
    await act(async () => {
      request.reject(new Error("save failed"));
      expect(await saved).toBe(false);
    });
    expect(result.current.notes).toEqual([note("new", "New"), note(), note("n2", "Second edited")]);
  });

  it("does not resurrect another successfully deleted note when deletion fails", async () => {
    const request = deferred<void>();
    api.delete.mockReturnValueOnce(request.promise).mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useNotes());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let removed!: Promise<boolean>;
    act(() => { removed = result.current.deleteNote("n1"); });
    await act(async () => { expect(await result.current.deleteNote("n2")).toBe(true); });
    await act(async () => {
      request.reject(new Error("delete failed"));
      expect(await removed).toBe(false);
    });
    expect(result.current.notes).toEqual([note()]);
  });
});
