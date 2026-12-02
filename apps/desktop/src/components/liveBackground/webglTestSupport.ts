import { vi } from "vitest";

/** Mock only the browser's GPU boundary; resource ownership stays real. */
export function webglFixture() {
  let id = 0;
  const api = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, TRIANGLES: 8,
    MAX_VIEWPORT_DIMS: 9, MAX_RENDERBUFFER_SIZE: 10, NO_ERROR: 0,
    createShader: vi.fn().mockImplementation(() => ({ id: ++id })),
    shaderSource: vi.fn(), compileShader: vi.fn(),
    getShaderParameter: vi.fn().mockReturnValue(true), deleteShader: vi.fn(),
    createProgram: vi.fn().mockImplementation(() => ({ id: ++id })),
    attachShader: vi.fn(), detachShader: vi.fn(), linkProgram: vi.fn(),
    getProgramParameter: vi.fn().mockReturnValue(true), deleteProgram: vi.fn(),
    getUniformLocation: vi.fn().mockImplementation((_program: unknown, name: string) => ({ name })),
    getAttribLocation: vi.fn().mockReturnValue(0),
    createBuffer: vi.fn().mockImplementation(() => ({ id: ++id })),
    bindBuffer: vi.fn(), bufferData: vi.fn(), deleteBuffer: vi.fn(),
    useProgram: vi.fn(), enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(),
    getParameter: vi.fn().mockImplementation((name: number) => name === 9 ? new Int32Array([4096, 4096]) : 4096),
    uniform3fv: vi.fn(), uniform1f: vi.fn(), uniform2f: vi.fn(), viewport: vi.fn(),
    drawArrays: vi.fn(), isContextLost: vi.fn().mockReturnValue(false),
    getError: vi.fn().mockReturnValue(0),
  };
  const gl = api as unknown as WebGLRenderingContext;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl);
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, { clientWidth: { value: 3840 }, clientHeight: { value: 2160 } });
  return { api, gl, canvas };
}
