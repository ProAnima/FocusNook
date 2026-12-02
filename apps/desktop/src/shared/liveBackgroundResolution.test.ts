import { describe, expect, it } from "vitest";
import { liveBackgroundResolution, LIVE_BACKGROUND_MAX_PIXELS } from "./liveBackgroundResolution";

describe("live background backing resolution", () => {
  it("bounds retina, ultrawide and portrait buffers while preserving aspect ratio", () => {
    for (const [width, height] of [[3840, 2160], [8000, 400], [400, 8000], [1080, 2400]]) {
      const size = liveBackgroundResolution(width, height, 4);
      expect(size.width * size.height).toBeLessThanOrEqual(LIVE_BACKGROUND_MAX_PIXELS);
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(2048);
      expect(Math.abs(size.width / width - size.height / height)).toBeLessThan(0.003);
    }
  });

  it("respects device GPU limits and avoids needless supersampling", () => {
    expect(liveBackgroundResolution(400, 600, 4)).toEqual({ width: 600, height: 900 });
    expect(liveBackgroundResolution(1600, 800, 2, 512)).toEqual({ width: 512, height: 256 });
    expect(liveBackgroundResolution(400, 600, 1)).toEqual({ width: 400, height: 600 });
  });

  it("keeps zero-size and invalid measurements finite and nonzero", () => {
    expect(liveBackgroundResolution(0, 0, 0)).toEqual({ width: 1, height: 1 });
    expect(liveBackgroundResolution(NaN, Infinity, Infinity)).toEqual({ width: 1, height: 1 });
  });
});
