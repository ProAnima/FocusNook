import { afterEach, describe, expect, it, vi } from "vitest";
import { liveBackgroundEnvironment } from "./liveBackgroundTestSupport";
import { createLiveBackgroundAnimation } from "./liveBackgroundAnimation";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("live background active-time animation", () => {
  it.each([60, 120, 144])("caps draws at 30fps on a %sHz display without using the global RAF epoch", (hz) => {
    const env = liveBackgroundEnvironment();
    const draw = vi.fn();
    const animation = createLiveBackgroundAnimation(draw);
    animation.invalidate();
    animation.setRunning(true);
    for (let i = 0; i <= hz; i++) env.frame(500_000 + i * 1000 / hz);
    expect(draw).toHaveBeenCalledTimes(31);
    expect(draw.mock.calls[0][0]).toBe(0);
    expect(draw.mock.calls[1][0]).toBeLessThan(0.05);
    expect(draw.mock.lastCall?.[0]).toBeCloseTo(1);
    animation.dispose();
    expect(env.frames.size).toBe(0);
  });

  it("excludes hidden/reduced time and clamps long stalls without catch-up bursts", () => {
    const env = liveBackgroundEnvironment();
    const draw = vi.fn();
    const animation = createLiveBackgroundAnimation(draw);
    animation.setRunning(true);
    env.frame(2000);
    env.frame(2040);
    animation.setRunning(false);
    expect(env.frames.size).toBe(0);
    animation.setRunning(true);
    env.frame(700_000);
    env.frame(700_040);
    expect(draw.mock.lastCall?.[0]).toBeCloseTo(0.08);
    env.frame(800_000);
    expect(draw.mock.lastCall?.[0]).toBeCloseTo(0.18);
    expect(draw).toHaveBeenCalledTimes(3);
    animation.dispose();
  });

  it("coalesces animated invalidations, redraws a paused frame, and ignores stale callbacks after disposal", () => {
    const env = liveBackgroundEnvironment();
    const draw = vi.fn();
    const animation = createLiveBackgroundAnimation(draw);
    animation.setRunning(true);
    const stale = [...env.frames.values()][0];
    animation.invalidate();
    animation.invalidate();
    expect(draw).not.toHaveBeenCalled();
    env.frame(0);
    env.frame(34);
    expect(draw).toHaveBeenCalledTimes(1);
    animation.setRunning(false);
    animation.invalidate();
    expect(draw).toHaveBeenLastCalledWith(0.034);
    animation.dispose();
    stale(10_000);
    animation.invalidate();
    animation.setRunning(true);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(env.frames.size).toBe(0);
  });
});
