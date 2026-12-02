import { useEffect, useRef, type CSSProperties } from "react";
import { getLiveThemeShader } from "../shared/themeCatalog";
import type { ResolvedTheme } from "../shared/theme-context";
import { mountLiveBackground } from "./liveBackground/lifecycle";

export function LiveBackground({ theme }: { theme: ResolvedTheme }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const config = getLiveThemeShader(theme);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !config) return;
    return mountLiveBackground(container, canvas, config);
  }, [config]);

  if (!config) return null;
  const [a, b, c] = config.colors;
  const style = {
    "--live-bg-a": a,
    "--live-bg-b": b,
    "--live-bg-c": c,
    "--live-bg-intensity": config.intensity,
    "--live-bg-duration": `${24 / config.speed}s`,
  } as CSSProperties;

  return (
    <div ref={containerRef} className="live-background" style={style}
      data-renderer="fallback" data-motion="paused" aria-hidden="true">
      <canvas ref={canvasRef} className="live-background-canvas" />
      <span className="live-background-fallback" />
    </div>
  );
}
