import { FRAGMENT_SHADER, VERTEX_SHADER } from "./shaders";

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  let compiled = false;
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    compiled = Boolean(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
    return compiled ? shader : null;
  } finally {
    if (!compiled) gl.deleteShader(shader);
  }
}

function link(gl: WebGLRenderingContext) {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  if (!vertex) return null;
  let fragment: WebGLShader | null = null;
  let program: WebGLProgram | null = null;
  let linked = false;
  let attached = false;
  try {
    fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!fragment) return null;
    program = gl.createProgram();
    if (!program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    attached = true;
    gl.linkProgram(program);
    linked = Boolean(gl.getProgramParameter(program, gl.LINK_STATUS));
    return linked ? program : null;
  } finally {
    if (program && attached) {
      gl.detachShader(program, vertex);
      if (fragment) gl.detachShader(program, fragment);
    }
    gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    if (program && !linked) gl.deleteProgram(program);
  }
}

function locations(gl: WebGLRenderingContext, program: WebGLProgram) {
  const names = ["resolution", "motion", "intensity", "color_a", "color_b", "color_c"] as const;
  const uniforms = names.map((name) => gl.getUniformLocation(program, `u_${name}`));
  const position = gl.getAttribLocation(program, "a_position");
  if (position < 0 || uniforms.some((uniform) => uniform === null)) return null;
  const [resolution, motion, intensity, colorA, colorB, colorC] = uniforms;
  return { position, resolution, motion, intensity, colorA, colorB, colorC };
}

function bindTriangle(gl: WebGLRenderingContext, position: number, buffer: WebGLBuffer) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // One oversized triangle covers the viewport without a diagonal seam.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
}

export function createGpuResources(gl: WebGLRenderingContext) {
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let ready = false;
  const dispose = () => {
    if (buffer) gl.deleteBuffer(buffer);
    if (program) { gl.useProgram(null); gl.deleteProgram(program); }
    buffer = null;
    program = null;
  };
  try {
    program = link(gl);
    if (!program) return null;
    const uniforms = locations(gl, program);
    if (!uniforms) return null;
    buffer = gl.createBuffer();
    if (!buffer) return null;
    gl.useProgram(program);
    bindTriangle(gl, uniforms.position, buffer);
    ready = true;
    return { uniforms, dispose };
  } finally {
    if (!ready) dispose();
  }
}
