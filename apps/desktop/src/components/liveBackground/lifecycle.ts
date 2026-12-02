import { createLiveBackgroundAnimation } from "../../shared/liveBackgroundAnimation";
import { observeLiveBackgroundMotion, type LiveBackgroundMotion } from "../../shared/liveBackgroundMotion";
import type { LiveThemeShaderConfig } from "../../shared/themeCatalog";
import { createLiveBackgroundRenderer, type LiveBackgroundRenderer } from "./renderer";

class LiveBackgroundSession {
  private renderer: LiveBackgroundRenderer | null = null;
  private attempted = false;
  private disposed = false;
  private sizeDirty = true;
  private motion: LiveBackgroundMotion = { hidden: true, reduced: false, running: false };
  private animation = createLiveBackgroundAnimation((seconds) => this.draw(seconds));
  private observer: ResizeObserver;
  private stopMotion: () => void;

  constructor(private container: HTMLElement, private canvas: HTMLCanvasElement,
    private config: LiveThemeShaderConfig) {
    canvas.addEventListener("webglcontextlost", this.lost);
    canvas.addEventListener("webglcontextrestored", this.restored);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    window.addEventListener("resize", this.resize);
    this.stopMotion = observeLiveBackgroundMotion((motion) => this.update(motion));
  }

  private fallback() {
    this.animation.setRunning(false);
    this.container.dataset.renderer = "fallback";
    this.renderer?.dispose();
    this.renderer = null;
    // Release the buffer without losing a context reused by React StrictMode.
    this.canvas.width = this.canvas.height = 1;
  }

  private draw(seconds: number) {
    if (this.disposed || this.motion.hidden || !this.renderer) return;
    try {
      if (this.sizeDirty) { this.renderer.resize(); this.sizeDirty = false; }
      if (this.renderer.draw(seconds)) this.container.dataset.renderer = "webgl";
      else this.fallback();
    } catch {
      // expected: a driver failure must not break the app or keep scheduling draws.
      this.fallback();
    }
  }

  private update(motion: LiveBackgroundMotion) {
    if (this.disposed) return;
    this.motion = motion;
    this.container.dataset.motion = motion.running ? "running" : "paused";
    this.animation.setRunning(false);
    if (motion.hidden) return;
    if (!this.attempted) {
      this.attempted = true;
      this.renderer = createLiveBackgroundRenderer(this.canvas, this.config);
      this.sizeDirty = true;
      if (!this.renderer) this.fallback();
    }
    this.animation.invalidate();
    this.animation.setRunning(motion.running && this.renderer !== null);
  }

  private resize = () => {
    if (this.disposed) return;
    this.sizeDirty = true;
    if (!this.motion.hidden) this.animation.invalidate();
  };

  private lost = (event: Event) => {
    event.preventDefault();
    this.attempted = true;
    this.fallback();
  };

  private restored = () => {
    if (this.disposed || this.renderer) return;
    this.attempted = false;
    this.update(this.motion);
  };

  dispose = () => {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMotion();
    this.observer.disconnect();
    window.removeEventListener("resize", this.resize);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.animation.dispose();
    this.fallback();
    this.container.dataset.motion = "paused";
  };
}

export function mountLiveBackground(container: HTMLElement, canvas: HTMLCanvasElement,
  config: LiveThemeShaderConfig) {
  return new LiveBackgroundSession(container, canvas, config).dispose;
}
