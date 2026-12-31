export const SECTION_CAP_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWorldPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }
`;
export const SECTION_CAP_FRAGMENT = /* glsl */ `
  uniform vec3 uCapColor; uniform float uHatchEnabled; uniform float uHatchScale; varying vec3 vWorldPos;
  void main() { float stripe = smoothstep(0.42, 0.50, abs(fract((vWorldPos.x + vWorldPos.y + vWorldPos.z) * uHatchScale) - 0.5)); gl_FragColor = vec4(mix(uCapColor, mix(uCapColor * 0.42, uCapColor, stripe), uHatchEnabled), 0.96); }
`;
