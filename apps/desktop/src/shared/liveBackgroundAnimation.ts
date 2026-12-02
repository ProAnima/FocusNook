const FRAME_INTERVAL = 1000 / 30;
const MAX_STEP = 100;

/** Local active time excludes pauses and bounds jumps after a busy main thread. */
export function createLiveBackgroundAnimation(draw: (seconds: number) => void) {
  let frame: number | null = null;
  let previous: number | null = null;
  let elapsed = 0;
  let sinceDraw = 0;
  let running = false;
  let disposed = false;

  function tick(timestamp: number) {
    frame = null;
    if (!running || disposed) return;
    const delta = previous === null ? 0 : Math.max(0, Math.min(MAX_STEP, timestamp - previous));
    previous = timestamp;
    elapsed += delta;
    sinceDraw += delta;
    if (sinceDraw + 0.001 >= FRAME_INTERVAL) {
      sinceDraw = Math.max(0, sinceDraw - FRAME_INTERVAL) % FRAME_INTERVAL;
      draw(elapsed / 1000);
    }
    if (running && !disposed) frame = requestAnimationFrame(tick);
  }

  function setRunning(next: boolean) {
    if (disposed || running === next) return;
    running = next;
    previous = null;
    sinceDraw = 0;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = next ? requestAnimationFrame(tick) : null;
  }

  return {
    setRunning,
    // Animated resizes coalesce into the next capped frame. Paused ones redraw now.
    invalidate: () => { if (!disposed && !running) draw(elapsed / 1000); },
    dispose: () => { setRunning(false); disposed = true; },
  };
}
