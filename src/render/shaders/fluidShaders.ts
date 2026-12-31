export const FLUID_VERTEX = /* glsl */ `
  #include <clipping_planes_pars_vertex>
  uniform float uTime;
  uniform float uWaveAmp;
  uniform float uWaveSpeed;
  uniform float uCylinderMode;
  uniform float uRadius;
  uniform float uLength;
  uniform float uTanHalfLen;
  uniform float uBottomFrac;
  uniform float uTopFrac;
  uniform float uTurbulence;
  varying vec2 vUv;
  varying float vWave;
  varying float vRelDepth;
  varying float vIsTop;
  varying float vCutDist;
  varying vec3 vFluidNormal;

  void main() {
    vUv = uv;
    vec3 pos = position;
    vec3 nrm = normal;
    float wave = 0.0;
    float relDepth = uv.y;
    float isTop = normal.y > 0.5 ? 1.0 : 0.0;

    if (uCylinderMode > 0.5) {
      float R = max(uRadius, 0.05);
      float halfLen = max(uLength * 0.5, 0.05);
      float u = clamp(pos.y + 0.5, 0.0, 1.0);
      float s = clamp(pos.z * 2.0, -1.0, 1.0);
      float along = clamp((pos.x + halfLen) / max(uLength, 0.001), 0.0, 1.0);
      float turb = (0.35 + 1.45 * clamp(uTurbulence, 0.0, 2.0)) * mix(1.55, 0.52, along);
      float t = uTime * uWaveSpeed;
      float wTop = uWaveAmp * turb * (
        sin(pos.x * 3.8 - t * 3.2) * 0.62 +
        cos(s * R * 3.1 + t * 2.3) * 0.38 +
        0.24 * sin(pos.x * 9.5 - t * 5.0)
      );
      float wBot = (uBottomFrac > 0.005)
        ? uWaveAmp * 0.65 * turb * (sin(pos.x * 3.4 - t * 2.5) * 0.68 + cos(s * R * 2.7 + t * 1.9) * 0.32)
        : 0.0;

      float yBot = mix(-R * 0.985, R * 0.96, clamp(uBottomFrac, 0.0, 0.96)) + wBot;
      float yTop = mix(-R * 0.95, R * 0.985, clamp(uTopFrac, 0.02, 0.99)) + wTop;
      yTop = max(yTop, yBot + 0.03 * R);
      float yClamped = clamp(mix(yBot, yTop, u), -R * 0.992, R * 0.992);

      float tanHalf = max(uTanHalfLen, 0.0);
      float dxCap = (tanHalf > 0.001 && tanHalf < halfLen) ? max(0.0, abs(pos.x) - tanHalf) : 0.0;
      float rAtX = sqrt(max(0.0004, R * R - dxCap * dxCap));
      float chordZ = sqrt(max(0.0001, rAtX * rAtX - yClamped * yClamped));

      pos.y = yClamped;
      pos.z = s * chordZ;
      wave = mix(wBot, wTop, u);
      relDepth = u;

      if (abs(normal.z) > 0.5) {
        nrm = normalize(vec3(dxCap > 0.0 ? sign(pos.x) * dxCap : 0.0, yClamped, pos.z));
      } else if (normal.y > 0.5) {
        nrm = normalize(vec3(-cos(pos.x * 3.8 - t * 3.2) * uWaveAmp * turb * 2.0, 1.0, 0.0));
      }
    } else {
      if (normal.y > 0.5) {
        float t = uTime * uWaveSpeed;
        wave = sin(pos.x * 3.1 + t * 2.4) * uWaveAmp + cos(pos.z * 2.7 - t * 1.9) * (uWaveAmp * 0.6);
        pos.y += wave;
      }
    }

    vWave = wave;
    vRelDepth = relDepth;
    vIsTop = isTop;
    vCutDist = pos.z;
    vFluidNormal = normalize(normalMatrix * nrm);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

export const FLUID_FRAGMENT = /* glsl */ `
  #include <clipping_planes_pars_fragment>
  uniform float uTime;
  uniform float uWaveSpeed;
  uniform vec3 uBaseColor;
  uniform vec3 uMeniscusColor;
  uniform float uOpacity;
  uniform float uCylinderMode;
  uniform float uSelected;
  varying vec2 vUv;
  varying float vWave;
  varying float vRelDepth;
  varying float vIsTop;
  varying float vCutDist;
  varying vec3 vFluidNormal;

  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vFluidNormal);
    vec3 l = normalize(vec3(0.35, 0.85, 0.55));
    float diff = 0.55 + 0.45 * max(dot(n, l), 0.0);
    float fresnel = pow(1.0 - clamp(abs(n.z), 0.0, 1.0), 2.2);
    float foam = smoothstep(0.01, 0.055, abs(vWave)) * 0.28;
    float caustic = sin(vUv.x * 16.0 - uTime * uWaveSpeed * 1.9) * 0.06;

    vec3 deepCol = uBaseColor * mix(0.76, 1.08, vRelDepth);
    vec3 col = deepCol * diff + vec3(caustic);
    if (uCylinderMode > 0.5) {
      float surfaceRim = smoothstep(0.84, 0.99, vRelDepth) * 0.55 + vIsTop * 0.28;
      col = mix(col, uMeniscusColor, clamp(surfaceRim + foam + fresnel * 0.22, 0.0, 0.72));
    } else {
      col = mix(col, uMeniscusColor, foam) * (0.85 + 0.15 * sin(vUv.x * 12.0));
    }
    if (uSelected > 0.5) col = mix(col, vec3(0.22, 0.74, 0.97), 0.28);
    gl_FragColor = vec4(col, uOpacity);
  }
`;
