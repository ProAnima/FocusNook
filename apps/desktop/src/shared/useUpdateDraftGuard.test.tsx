import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Note } from "./commands";
import { useNoteComposer } from "../components/notes/useNoteComposer";
import { useNoteEditor } from "../components/notes/useNoteEditor";
import { useAudioRecorder } from "./useAudioRecorder";
import { beginUpdateDraftWork, canInstallUpdate, runWithUpdateDraftGuard, useUpdateDraftGuard } from "./useUpdateDraftGuard";

afterEach(() => vi.unstubAllGlobals());

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("update draft registry", () => {
  it("requires every mounted blocker to clear, including after StrictMode remounts", () => {
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
    const first = renderHook(({ dirty }) => useUpdateDraftGuard(dirty), { initialProps: { dirty: false }, wrapper });
    const second = renderHook(() => useUpdateDraftGuard(true));
    expect(canInstallUpdate()).toBe(false);
    first.rerender({ dirty: true });
    second.unmount();
    expect(canInstallUpdate()).toBe(false);
    first.rerender({ dirty: false });
    expect(canInstallUpdate()).toBe(true);
    first.rerender({ dirty: true });
    first.unmount();
    expect(canInstallUpdate()).toBe(true);
  });

  it("registers in-flight work synchronously and retains every overlapping operation", async () => {
    const first = deferred<void>();
    const second = deferred<void>();
    const a = runWithUpdateDraftGuard(() => first.promise);
    const b = runWithUpdateDraftGuard(() => second.promise);
    expect(canInstallUpdate()).toBe(false);
    first.resolve();
    await a;
    expect(canInstallUpdate()).toBe(false);
    second.resolve();
    await b;
    expect(canInstallUpdate()).toBe(true);
  });

  it("releases rejected and synchronously throwing operations", async () => {
    const failed = deferred<void>();
    const pending = runWithUpdateDraftGuard(() => failed.promise);
    failed.reject(new Error("synthetic failure"));
    await expect(pending).rejects.toThrow("synthetic failure");
    await expect(runWithUpdateDraftGuard(() => { throw new Error("sync failure"); })).rejects.toThrow("sync failure");
    expect(canInstallUpdate()).toBe(true);
  });

  it("makes independent work release idempotent", () => {
    const first = beginUpdateDraftWork();
    const second = beginUpdateDraftWork();
    first();
    first();
    expect(canInstallUpdate()).toBe(false);
    second();
    expect(canInstallUpdate()).toBe(true);
  });
});

describe("note update guard", () => {
  const created: Note = { id: "synthetic-note", title: null, body: "Draft", kind: "text", audioPath: null, groupId: null };

  it("refuses a dirty draft without submitting and retains it after a failed save", async () => {
    const add = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(created);
    const { result } = renderHook(() => useNoteComposer(add, null));
    expect(canInstallUpdate()).toBe(true);
    act(() => result.current.setDraft("Draft"));
    expect(canInstallUpdate()).toBe(false);
    expect(add).not.toHaveBeenCalled();
    await act(() => result.current.submit());
    expect(result.current.draft).toBe("Draft");
    expect(canInstallUpdate()).toBe(false);
    await act(() => result.current.submit());
    expect(result.current.draft).toBe("");
    expect(canInstallUpdate()).toBe(true);
  });

  it("keeps a pending note save blocked after its editor unmounts", async () => {
    const request = deferred<Note | null>();
    const { result, unmount } = renderHook(() => useNoteComposer(() => request.promise, null));
    act(() => result.current.setDraft("Draft"));
    let pending!: Promise<void>;
    act(() => { pending = result.current.submit(); });
    unmount();
    expect(canInstallUpdate()).toBe(false);
    await act(async () => { request.resolve(created); await pending; });
    expect(canInstallUpdate()).toBe(true);
  });

  it("blocks whitespace-only composer drafts and emptied existing notes", () => {
    const composer = renderHook(() => useNoteComposer(vi.fn(), null));
    act(() => composer.result.current.setDraft(" "));
    expect(canInstallUpdate()).toBe(false);
    composer.unmount();
    const editor = renderHook(() => useNoteEditor("Original", vi.fn()));
    expect(canInstallUpdate()).toBe(true);
    act(() => editor.result.current.setValue(""));
    expect(editor.result.current.canSave).toBe(false);
    expect(canInstallUpdate()).toBe(false);
    act(() => editor.result.current.setValue("Original"));
    expect(canInstallUpdate()).toBe(true);
  });
});

it("blocks microphone permission, recording and stopped audio awaiting encoding", async () => {
  const permission = deferred<MediaStream>();
  const track = { stop: vi.fn() };
  let finishEncoding!: () => void;
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => permission.promise } });
  vi.stubGlobal("MediaRecorder", class {
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() {}
    stop() {
      this.ondataavailable?.({ data: new Blob(["synthetic audio"]) });
      this.onstop?.();
    }
  });
  vi.stubGlobal("FileReader", class {
    result = "data:audio/webm;base64,c3ludGhldGlj";
    onloadend?: () => void;
    readAsDataURL() { finishEncoding = () => this.onloadend?.(); }
  });
  const onRecorded = vi.fn();
  const { result, unmount } = renderHook(() => useAudioRecorder(onRecorded));
  let starting!: Promise<void>;
  act(() => { starting = result.current.start(); });
  expect(canInstallUpdate()).toBe(false);
  await act(async () => {
    permission.resolve({ getTracks: () => [track] } as unknown as MediaStream);
    await starting;
  });
  expect(result.current.recording).toBe(true);
  expect(canInstallUpdate()).toBe(false);
  act(() => result.current.stop());
  expect(result.current.recording).toBe(false);
  expect(canInstallUpdate()).toBe(false);
  unmount();
  expect(canInstallUpdate()).toBe(false);
  await act(async () => { finishEncoding(); });
  expect(onRecorded).toHaveBeenCalledExactlyOnceWith("c3ludGhldGlj");
  expect(track.stop).toHaveBeenCalledOnce();
  expect(canInstallUpdate()).toBe(true);
});
