import { afterEach, describe, expect, it, vi } from "vitest";
import { getLiveThemeShader } from "../../shared/themeCatalog";
import { LIVE_BACKGROUND_MAX_PIXELS } from "../../shared/liveBackgroundResolution";
import { createLiveBackgroundRenderer } from "./renderer";
import { webglFixture } from "./webglTestSupport";

const config = getLiveThemeShader("aurora")!;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("live WebGL renderer", () => {
  it("bounds backing resolution and GPU attachments, and checks GL errors only after resize", () => {
    const { canvas, api } = webglFixture();
    vi.stubGlobal("devicePixelRatio", 4);
    const renderer = createLiveBackgroundRenderer(canvas, config)!;
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith("webgl", expect.objectContaining({
      antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "low-power",
    }));
    renderer.resize();
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(LIVE_BACKGROUND_MAX_PIXELS);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(2048);
    expect(renderer.draw(0)).toBe(true);
    expect(renderer.draw(1)).toBe(true);
    expect(api.getError).toHaveBeenCalledTimes(1);
    renderer.resize();
    renderer.draw(2);
    expect(api.getError).toHaveBeenCalledTimes(2);
    expect(api.drawArrays).toHaveBeenLastCalledWith(api.TRIANGLES, 0, 3);
    renderer.dispose();
  });

  it("keeps shader motion uniforms bounded for long sessions", () => {
    const { canvas, api } = webglFixture();
    const renderer = createLiveBackgroundRenderer(canvas, config)!;
    renderer.resize();
    renderer.draw(0);
    renderer.draw(1_000_000_000);
    const motion = api.uniform2f.mock.calls.filter(([location]) => location.name === "u_motion");
    for (const [, x, y] of motion) {
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
    }
    renderer.dispose();
  });

  it("reports context loss and draw errors for the lifecycle fallback", () => {
    const { canvas, api } = webglFixture();
    const renderer = createLiveBackgroundRenderer(canvas, config)!;
    renderer.resize();
    api.getError.mockReturnValueOnce(1285);
    expect(renderer.draw(0)).toBe(false);
    api.isContextLost.mockReturnValue(true);
    expect(renderer.draw(1)).toBe(false);
    expect(api.drawArrays).toHaveBeenCalledTimes(1);
    renderer.dispose();
  });

  it("cleans up GPU objects if applying theme uniforms throws", () => {
    const { canvas, api } = webglFixture();
    api.uniform3fv.mockImplementationOnce(() => { throw new Error("driver"); });
    expect(createLiveBackgroundRenderer(canvas, config)).toBeNull();
    expect(api.deleteBuffer).toHaveBeenCalledTimes(1);
    expect(api.deleteProgram).toHaveBeenCalledTimes(1);
  });

  it("returns fallback availability when context creation fails or throws", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const canvas = document.createElement("canvas");
    expect(createLiveBackgroundRenderer(canvas, config)).toBeNull();
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledTimes(2);
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => { throw new Error("unsupported"); });
    expect(createLiveBackgroundRenderer(canvas, config)).toBeNull();
  });
});
