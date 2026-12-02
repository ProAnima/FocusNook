import { observeLiveBackgroundMotion } from "./liveBackgroundMotion";

export function mountLiveBackgroundPointer() {
  const root = document.documentElement;
  let frame: number | null = null;
  let x = 0;
  let y = 0;

  function reset() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    root.style.removeProperty("--pointer-x");
    root.style.removeProperty("--pointer-y");
    window.removeEventListener("pointermove", move);
  }

  function move(event: PointerEvent) {
    x = Math.max(-0.5, Math.min(0.5, event.clientX / Math.max(1, window.innerWidth) - 0.5));
    y = Math.max(-0.5, Math.min(0.5, event.clientY / Math.max(1, window.innerHeight) - 0.5));
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      root.style.setProperty("--pointer-x", x.toFixed(3));
      root.style.setProperty("--pointer-y", y.toFixed(3));
    });
  }

  const stopMotion = observeLiveBackgroundMotion(({ running }) => {
    reset();
    if (running) window.addEventListener("pointermove", move, { passive: true });
  });
  return () => { stopMotion(); reset(); };
}
