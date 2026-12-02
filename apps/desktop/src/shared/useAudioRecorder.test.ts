import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAudioRecorder } from "./useAudioRecorder";
import { canInstallUpdate } from "./useUpdateDraftGuard";

afterEach(() => vi.unstubAllGlobals());

function streamFixture() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const stream = { getTracks: () => tracks } as unknown as MediaStream;
  return { stream, tracks };
}

function deferredStream() {
  let resolve!: (stream: MediaStream) => void;
  const promise = new Promise<MediaStream>((yes) => { resolve = yes; });
  return { promise, resolve };
}

describe("audio recorder resource cleanup", () => {
  it("closes late permission tracks after unmount without constructing or starting a recorder", async () => {
    const permission = deferredStream();
    const { stream, tracks } = streamFixture();
    const construct = vi.fn();
    const start = vi.fn();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => permission.promise } });
    vi.stubGlobal("MediaRecorder", class {
      constructor() { construct(); }
      start = start;
    });
    const onRecorded = vi.fn();
    const { result, unmount } = renderHook(() => useAudioRecorder(onRecorded));
    let starting!: Promise<void>;
    act(() => { starting = result.current.start(); });
    expect(canInstallUpdate()).toBe(false);
    unmount();
    expect(canInstallUpdate()).toBe(false);
    await act(async () => { permission.resolve(stream); await starting; });
    tracks.forEach((track) => expect(track.stop).toHaveBeenCalledOnce());
    expect(construct).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
    expect(canInstallUpdate()).toBe(true);
  });

  it.each(["constructor", "start"])("closes every acquired track and releases the token when %s fails", async (failure) => {
    const { stream, tracks } = streamFixture();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    vi.stubGlobal("MediaRecorder", class {
      constructor() { if (failure === "constructor") throw new Error("synthetic constructor failure"); }
      start() { throw new Error("synthetic start failure"); }
    });
    const onRecorded = vi.fn();
    const { result } = renderHook(() => useAudioRecorder(onRecorded));
    await act(() => result.current.start());
    tracks.forEach((track) => expect(track.stop).toHaveBeenCalledOnce());
    expect(result.current.recording).toBe(false);
    expect(result.current.error).not.toBeNull();
    expect(onRecorded).not.toHaveBeenCalled();
    expect(canInstallUpdate()).toBe(true);
  });

  it("keeps the token after active-recording unmount until encoding finishes", async () => {
    const { stream, tracks } = streamFixture();
    let finishEncoding!: () => void;
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    vi.stubGlobal("MediaRecorder", class {
      onstop?: () => void;
      start() {}
      stop() { this.onstop?.(); }
    });
    vi.stubGlobal("FileReader", class {
      result = "data:audio/webm;base64,";
      onloadend?: () => void;
      readAsDataURL() { finishEncoding = () => this.onloadend?.(); }
    });
    const onRecorded = vi.fn();
    const { result, unmount } = renderHook(() => useAudioRecorder(onRecorded));
    await act(() => result.current.start());
    expect(result.current.recording).toBe(true);
    unmount();
    tracks.forEach((track) => expect(track.stop).toHaveBeenCalledOnce());
    expect(canInstallUpdate()).toBe(false);
    await act(async () => { finishEncoding(); });
    expect(onRecorded).toHaveBeenCalledOnce();
    expect(canInstallUpdate()).toBe(true);
  });
});
