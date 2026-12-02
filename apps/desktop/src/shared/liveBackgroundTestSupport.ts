import { vi } from "vitest";

export function liveBackgroundEnvironment() {
  let hidden = false;
  let reduced = false;
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const media = new EventTarget() as MediaQueryList;
  Object.defineProperty(media, "matches", { get: () => reduced });
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => frames.delete(id)));
  const observers: { resize: () => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal("ResizeObserver", class {
    disconnect = vi.fn();
    observe = vi.fn();
    constructor(callback: ResizeObserverCallback) {
      observers.push({ resize: () => callback([], this as unknown as ResizeObserver), disconnect: this.disconnect });
    }
  });
  return environmentControls(frames, media, observers,
    (value) => { hidden = value; }, (value) => { reduced = value; });
}

function environmentControls(frames: Map<number, FrameRequestCallback>, media: MediaQueryList,
  observers: { resize: () => void; disconnect: ReturnType<typeof vi.fn> }[],
  setHidden: (value: boolean) => void, setReduced: (value: boolean) => void) {
  return {
    frames, media, observers,
    frame(timestamp: number) {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(timestamp));
    },
    hidden(value: boolean) { setHidden(value); document.dispatchEvent(new Event("visibilitychange")); },
    reduced(value: boolean) { setReduced(value); media.dispatchEvent(new Event("change")); },
    resize() { observers.forEach((observer) => observer.resize()); },
  };
}
