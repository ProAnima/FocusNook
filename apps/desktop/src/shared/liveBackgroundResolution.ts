// A soft, full-window background does not benefit from a retina-sized buffer.
export const LIVE_BACKGROUND_MAX_PIXELS = 1_048_576;
export const LIVE_BACKGROUND_MAX_EDGE = 2048;

export function liveBackgroundResolution(width: number, height: number, dpr = 1, gpuLimit = 2048) {
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const ratio = Number.isFinite(dpr) ? Math.max(0.1, Math.min(dpr, 1.5)) : 1;
  const edge = Number.isFinite(gpuLimit) ? Math.max(1, Math.min(gpuLimit, LIVE_BACKGROUND_MAX_EDGE)) : 1;
  const scale = Math.min(ratio, edge / w, edge / h, Math.sqrt(LIVE_BACKGROUND_MAX_PIXELS / (w * h)));
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}
