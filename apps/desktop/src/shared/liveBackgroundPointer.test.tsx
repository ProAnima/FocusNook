import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResolvedTheme } from "./theme-context";
import { liveBackgroundEnvironment } from "./liveBackgroundTestSupport";
import { useLiveBackgroundPointer } from "./useLiveBackgroundPointer";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const pointer = (x: number, y: number) => window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
const root = document.documentElement;

describe("live background pointer", () => {
  it("uses the latest pointer position when multiple events arrive before a frame", () => {
    const env = liveBackgroundEnvironment();
    const view = renderHook(() => useLiveBackgroundPointer("aurora"));
    pointer(0, 0);
    pointer(window.innerWidth, window.innerHeight);
    expect(env.frames.size).toBe(1);
    env.frame(0);
    expect(root.style.getPropertyValue("--pointer-x")).toBe("0.500");
    expect(root.style.getPropertyValue("--pointer-y")).toBe("0.500");
    view.unmount();
    expect(root.style.getPropertyValue("--pointer-x")).toBe("");
  });

  it("cancels pending updates on reduced motion or hiding, and resumes dynamically", () => {
    const env = liveBackgroundEnvironment();
    const view = renderHook(() => useLiveBackgroundPointer("sunset"));
    pointer(0, 0);
    env.reduced(true);
    expect(env.frames.size).toBe(0);
    pointer(0, 0);
    expect(env.frames.size).toBe(0);
    env.reduced(false);
    pointer(0, 0);
    env.frame(0);
    expect(root.style.getPropertyValue("--pointer-x")).toBe("-0.500");
    env.hidden(true);
    expect(root.style.getPropertyValue("--pointer-x")).toBe("");
    pointer(0, 0);
    expect(env.frames.size).toBe(0);
    env.hidden(false);
    pointer(0, 0);
    expect(env.frames.size).toBe(1);
    view.unmount();
    expect(env.frames.size).toBe(0);
  });

  it("registers no motion listeners for static themes and removes work when leaving a live theme", () => {
    const env = liveBackgroundEnvironment();
    const view = renderHook(({ theme }: { theme: ResolvedTheme }) => useLiveBackgroundPointer(theme), {
      initialProps: { theme: "light" },
    });
    expect(window.matchMedia).not.toHaveBeenCalled();
    pointer(0, 0);
    expect(env.frames.size).toBe(0);
    view.rerender({ theme: "aurora" });
    pointer(0, 0);
    expect(env.frames.size).toBe(1);
    view.rerender({ theme: "dark" });
    expect(env.frames.size).toBe(0);
    expect(root.style.getPropertyValue("--pointer-x")).toBe("");
    view.unmount();
  });
});
