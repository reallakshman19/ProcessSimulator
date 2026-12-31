export const FLOW_TUBE_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

export const FLOW_TUBE_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform float uTime;
  uniform float uFlowSpeed;
  uniform float uOpacity;
  uniform vec3 uBaseColor;
  uniform vec3 uFlowColor;
  uniform float uSelected;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vNormal), v = normalize(vViewPos), l = normalize(vec3(0.45, 0.78, 0.62));
    float diff = max(dot(n, l), 0.18), spec = pow(max(dot(reflect(-l, n), v), 0.0), 22.0) * 0.35;
    float phase = fract(vUv.x * 10.0 - uTime * uFlowSpeed * 0.85 - abs(fract(vUv.y * 2.0) - 0.5) * 0.35);
    float band = smoothstep(0.14, 0.24, phase) * (1.0 - smoothstep(0.38, 0.50, phase));
    vec3 col = mix(uBaseColor * (0.45 + 0.75 * diff) + vec3(spec), uFlowColor, band * 0.85);
    if (uSelected > 0.5) col = mix(col, vec3(0.22, 0.74, 0.97), 0.28);
    gl_FragColor = vec4(col, uOpacity);
  }
`;
