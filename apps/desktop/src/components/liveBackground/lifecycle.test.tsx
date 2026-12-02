import { StrictMode } from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveBackground } from "../LiveBackground";
import { liveBackgroundEnvironment } from "../../shared/liveBackgroundTestSupport";
import { createLiveBackgroundRenderer } from "./renderer";

vi.mock("./renderer", () => ({ createLiveBackgroundRenderer: vi.fn() }));

const renderer = () => ({ resize: vi.fn(), draw: vi.fn(() => true), dispose: vi.fn() });
let env: ReturnType<typeof liveBackgroundEnvironment>;
let gpu: ReturnType<typeof renderer>;

beforeEach(() => {
  env = liveBackgroundEnvironment();
  gpu = renderer();
  vi.mocked(createLiveBackgroundRenderer).mockReset().mockReturnValue(gpu);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("live background lifecycle", () => {
  it.each(["light", "dark"] as const)("does no animation, GPU, or observer work for %s", (theme) => {
    const view = render(<LiveBackground theme={theme} />);
    expect(view.container).toBeEmptyDOMElement();
    expect(createLiveBackgroundRenderer).not.toHaveBeenCalled();
    expect(window.matchMedia).not.toHaveBeenCalled();
    expect(env.observers).toHaveLength(0);
    expect(env.frames.size).toBe(0);
  });

  it("shows WebGL only after a successful first frame and coalesces resize into capped draws", () => {
    const view = render(<LiveBackground theme="aurora" />);
    const layer = view.container.firstElementChild;
    expect(gpu.draw).toHaveBeenCalledExactlyOnceWith(0);
    expect(gpu.resize).toHaveBeenCalledTimes(1);
    expect(layer).toHaveAttribute("data-renderer", "webgl");
    env.frame(800_000);
    env.frame(800_016);
    env.resize();
    env.resize();
    expect(gpu.resize).toHaveBeenCalledTimes(1);
    env.frame(800_034);
    expect(gpu.resize).toHaveBeenCalledTimes(2);
    expect(gpu.draw).toHaveBeenLastCalledWith(0.034);
    view.unmount();
    expect(gpu.dispose).toHaveBeenCalledTimes(1);
    expect(env.frames.size).toBe(0);
    expect(env.observers[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it("pauses hidden documents and resumes without advancing through the hidden interval", () => {
    const view = render(<LiveBackground theme="ocean" />);
    env.frame(1000);
    env.frame(1040);
    env.hidden(true);
    const draws = gpu.draw.mock.calls.length;
    expect(env.frames.size).toBe(0);
    expect(view.container.firstElementChild).toHaveAttribute("data-motion", "paused");
    env.resize();
    env.frame(800_000);
    expect(gpu.draw).toHaveBeenCalledTimes(draws);
    env.hidden(false);
    expect(gpu.draw).toHaveBeenLastCalledWith(0.04);
    env.frame(900_000);
    env.frame(900_040);
    expect(gpu.draw).toHaveBeenLastCalledWith(0.08);
    view.unmount();
  });

  it("handles dynamic reduced motion, redraws static resizes and restarts without a time jump", () => {
    const view = render(<LiveBackground theme="glacier" />);
    env.frame(1000);
    env.frame(1040);
    env.reduced(true);
    expect(env.frames.size).toBe(0);
    expect(view.container.firstElementChild).toHaveAttribute("data-motion", "paused");
    const draws = gpu.draw.mock.calls.length;
    env.resize();
    expect(gpu.resize).toHaveBeenCalledTimes(2);
    expect(gpu.draw).toHaveBeenCalledTimes(draws + 1);
    expect(gpu.draw).toHaveBeenLastCalledWith(0.04);
    env.reduced(false);
    env.frame(500_000);
    env.frame(500_040);
    expect(gpu.draw).toHaveBeenLastCalledWith(0.08);
    view.unmount();
  });

  it("defers GPU setup for an initially hidden document and uses a single reduced-motion frame", () => {
    env.hidden(true);
    env.reduced(true);
    const view = render(<LiveBackground theme="forest" />);
    expect(createLiveBackgroundRenderer).not.toHaveBeenCalled();
    env.resize();
    env.hidden(false);
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(1);
    expect(gpu.draw).toHaveBeenCalledExactlyOnceWith(0);
    expect(env.frames.size).toBe(0);
    view.unmount();
  });

  it("uses animated CSS on context loss and rebuilds resources on restoration", () => {
    const view = render(<LiveBackground theme="nebula" />);
    const canvas = view.container.querySelector("canvas")!;
    const lost = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(gpu.dispose).toHaveBeenCalledTimes(1);
    expect(env.frames.size).toBe(0);
    expect(view.container.firstElementChild).toHaveAttribute("data-renderer", "fallback");
    expect(view.container.firstElementChild).toHaveAttribute("data-motion", "running");
    expect(canvas.width * canvas.height).toBe(1);
    const restored = renderer();
    vi.mocked(createLiveBackgroundRenderer).mockReturnValue(restored);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(restored.resize).toHaveBeenCalledTimes(1);
    expect(restored.draw).toHaveBeenCalledExactlyOnceWith(0);
    expect(view.container.firstElementChild).toHaveAttribute("data-renderer", "webgl");
    view.unmount();
    expect(restored.dispose).toHaveBeenCalledTimes(1);
  });

  it("defers context restoration while hidden", () => {
    const view = render(<LiveBackground theme="sunset" />);
    const canvas = view.container.querySelector("canvas")!;
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    env.hidden(true);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(1);
    env.hidden(false);
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it("keeps a controllable CSS fallback without RAF or repeated setup attempts when WebGL is unavailable", () => {
    vi.mocked(createLiveBackgroundRenderer).mockReturnValue(null);
    const view = render(<LiveBackground theme="prism" />);
    const layer = view.container.firstElementChild;
    expect(layer).toHaveAttribute("data-renderer", "fallback");
    expect(layer).toHaveAttribute("data-motion", "running");
    expect(env.frames.size).toBe(0);
    env.reduced(true);
    expect(layer).toHaveAttribute("data-motion", "paused");
    env.reduced(false);
    env.hidden(true);
    expect(layer).toHaveAttribute("data-motion", "paused");
    env.hidden(false);
    expect(layer).toHaveAttribute("data-motion", "running");
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it.each(["false", "throw"])("stops scheduling and cleans up when a draw fails (%s)", (failure) => {
    const view = render(<LiveBackground theme="ember" />);
    if (failure === "throw") gpu.draw.mockImplementation(() => { throw new Error("driver failure"); });
    else gpu.draw.mockReturnValue(false);
    env.frame(0);
    env.frame(34);
    expect(view.container.firstElementChild).toHaveAttribute("data-renderer", "fallback");
    expect(env.frames.size).toBe(0);
    expect(gpu.dispose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(gpu.dispose).toHaveBeenCalledTimes(1);
  });

  it("cleans up theme switches, removes listeners and tolerates StrictMode's effect replay", () => {
    const removeMedia = vi.spyOn(env.media, "removeEventListener");
    const view = render(<StrictMode><LiveBackground theme="aurora" /></StrictMode>);
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(2);
    view.rerender(<StrictMode><LiveBackground theme="ocean" /></StrictMode>);
    expect(createLiveBackgroundRenderer).toHaveBeenCalledTimes(3);
    view.rerender(<StrictMode><LiveBackground theme="dark" /></StrictMode>);
    expect(env.frames.size).toBe(0);
    const draws = gpu.draw.mock.calls.length;
    env.hidden(true);
    env.hidden(false);
    env.reduced(true);
    env.resize();
    expect(gpu.draw).toHaveBeenCalledTimes(draws);
    expect(removeMedia).toHaveBeenCalledTimes(3);
    expect(gpu.dispose).toHaveBeenCalledTimes(3);
    expect(view.container).toBeEmptyDOMElement();
    view.unmount();
  });
});
