import type { LiveThemeShaderConfig } from "../../shared/themeCatalog";
import { liveBackgroundResolution } from "../../shared/liveBackgroundResolution";
import { createGpuResources } from "./gpuResources";

export interface LiveBackgroundRenderer {
  resize: () => void;
  draw: (seconds: number) => boolean;
  dispose: () => void;
}

function context(canvas: HTMLCanvasElement) {
  const options: WebGLContextAttributes = {
    antialias: false, alpha: false, depth: false, stencil: false,
    preserveDrawingBuffer: false, powerPreference: "low-power",
  };
  return (canvas.getContext("webgl", options)
    ?? canvas.getContext("experimental-webgl", options)) as WebGLRenderingContext | null;
}

function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function configure(gl: WebGLRenderingContext, gpu: NonNullable<ReturnType<typeof createGpuResources>>,
  config: LiveThemeShaderConfig) {
  const { colorA, colorB, colorC, intensity } = gpu.uniforms;
  gl.uniform3fv(colorA, rgb(config.colors[0]));
  gl.uniform3fv(colorB, rgb(config.colors[1]));
  gl.uniform3fv(colorC, rgb(config.colors[2]));
  gl.uniform1f(intensity, config.intensity);
}

function buildRenderer(gl: WebGLRenderingContext, canvas: HTMLCanvasElement,
  config: LiveThemeShaderConfig, gpu: NonNullable<ReturnType<typeof createGpuResources>>): LiveBackgroundRenderer {
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  const limit = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, viewport[0], viewport[1]);
  let checkErrors = true;
  configure(gl, gpu, config);
  return {
    resize() {
      const size = liveBackgroundResolution(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio, limit);
      if (canvas.width !== size.width) canvas.width = size.width;
      if (canvas.height !== size.height) canvas.height = size.height;
      gl.viewport(0, 0, size.width, size.height);
      gl.uniform2f(gpu.uniforms.resolution, size.width, size.height);
      checkErrors = true;
    },
    draw(seconds) {
      if (gl.isContextLost()) return false;
      // Bounded phases retain mediump precision even after days of active time.
      const phase = (seconds * config.speed * 0.12) % (Math.PI * 2);
      gl.uniform2f(gpu.uniforms.motion, Math.sin(phase), Math.cos(phase));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (checkErrors) {
        checkErrors = false;
        return gl.getError() === gl.NO_ERROR;
      }
      return true;
    },
    dispose: gpu.dispose,
  };
}

export function createLiveBackgroundRenderer(canvas: HTMLCanvasElement,
  config: LiveThemeShaderConfig): LiveBackgroundRenderer | null {
  let gpu: ReturnType<typeof createGpuResources> = null;
  try {
    const gl = context(canvas);
    if (!gl) return null;
    gpu = createGpuResources(gl);
    return gpu ? buildRenderer(gl, canvas, config, gpu) : null;
  } catch {
    // expected: unsupported/failed GPU setup keeps the CSS background available.
    gpu?.dispose();
    return null;
  }
}
