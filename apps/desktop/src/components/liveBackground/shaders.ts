export const VERTEX_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// Broad, continuous ribbons avoid grain and need no textures or noise sampling.
export const FRAGMENT_SHADER = `
precision mediump float;
uniform vec2 u_resolution;
uniform vec2 u_motion;
uniform float u_intensity;
uniform vec3 u_color_a;
uniform vec3 u_color_b;
uniform vec3 u_color_c;

void main() {
  vec2 rawUv = gl_FragCoord.xy / u_resolution;
  vec2 uv = rawUv - 0.5;
  uv.x *= u_resolution.x / u_resolution.y;
  float flow = sin(uv.x * 2.8 + u_motion.x * 1.4
    + sin(uv.y * 2.5 + u_motion.y)) * 0.5 + 0.5;
  float ribbon = sin(uv.y * 3.8 - uv.x * 1.3
    + u_motion.y * 1.8 + flow * 1.5) * 0.5 + 0.5;
  vec3 color = mix(u_color_a, u_color_b, smoothstep(0.1, 0.9, flow));
  color = mix(color, u_color_c, smoothstep(0.35, 1.0, ribbon) * 0.7);
  float vignette = 1.0 - smoothstep(0.18, 0.82, distance(rawUv, vec2(0.5, 0.52)));
  gl_FragColor = vec4(color * u_intensity * (0.56 + vignette * 0.42), 1.0);
}
`;
