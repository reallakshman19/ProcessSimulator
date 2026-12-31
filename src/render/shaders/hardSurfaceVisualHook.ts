import * as THREE from "three";
import { CLIP_MASK_ALL } from "../../contracts/ir";

export function isNodeClippedByCutaway(nodeClippable: boolean | undefined, nodeClipMask: number | undefined, cutawayAffectMask: number | undefined): boolean {
  if (!nodeClippable) return false;
  return ((nodeClipMask ?? CLIP_MASK_ALL) & (cutawayAffectMask ?? CLIP_MASK_ALL)) !== 0;
}

const REVEAL_HELPER_GLSL = /* glsl */ `
float cmsEvalRevealCoord(vec3 lp, vec3 bMin, vec3 bMax, float axisCode) {
  vec3 span = max(bMax - bMin, vec3(0.0001));
  vec3 norm = clamp((lp - bMin) / span, 0.0, 1.0);
  if (axisCode < 0.5) return norm.y;
  if (axisCode < 1.5) return norm.x;
  if (axisCode < 2.5) return 1.0 - norm.x;
  if (axisCode < 3.5) return 1.0 - norm.y;
  if (axisCode < 4.5) return norm.z;
  return 1.0 - norm.z;
}
`;

export interface NodeVisualUniform { value: THREE.Vector4; }

export function applyInstancedVisualHook(material: THREE.MeshStandardMaterial, localBoundsMin: THREE.Vector3, localBoundsMax: THREE.Vector3): void {
  material.customProgramCacheKey = () => "cms_instanced_visual_v14";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCmsBoundsMin = { value: localBoundsMin.clone() };
    shader.uniforms.uCmsBoundsMax = { value: localBoundsMax.clone() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aInstanceVisual;\nvarying vec4 vCmsVisual;\nvarying vec3 vCmsLocalPos;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvCmsVisual = aInstanceVisual;\nvCmsLocalPos = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uCmsBoundsMin;\nuniform vec3 uCmsBoundsMax;\nvarying vec4 vCmsVisual;\nvarying vec3 vCmsLocalPos;\n${REVEAL_HELPER_GLSL}`)
      .replace("#include <dithering_fragment>", `if (vCmsVisual.x <= 0.005) discard;\nif (vCmsVisual.y < 0.999) {\n  float rv = cmsEvalRevealCoord(vCmsLocalPos, uCmsBoundsMin, uCmsBoundsMax, vCmsVisual.w);\n  if (rv > vCmsVisual.y) discard;\n  float edgeBand = smoothstep(vCmsVisual.y - 0.045, vCmsVisual.y, rv);\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.22, 0.78, 0.98), edgeBand * 0.65);\n}\ngl_FragColor.rgb += vec3(0.18, 0.72, 1.0) * vCmsVisual.z * 0.85;\ngl_FragColor.a *= vCmsVisual.x;\n#include <dithering_fragment>`);
  };
  material.needsUpdate = true;
}

export function applyNodeVisualHook(material: THREE.MeshStandardMaterial, visualUniform: NodeVisualUniform, localBoundsMin: THREE.Vector3, localBoundsMax: THREE.Vector3): void {
  material.customProgramCacheKey = () => "cms_node_visual_v14";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCmsVisual = visualUniform;
    shader.uniforms.uCmsBoundsMin = { value: localBoundsMin.clone() };
    shader.uniforms.uCmsBoundsMax = { value: localBoundsMax.clone() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCmsLocalPos;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvCmsLocalPos = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec4 uCmsVisual;\nuniform vec3 uCmsBoundsMin;\nuniform vec3 uCmsBoundsMax;\nvarying vec3 vCmsLocalPos;\n${REVEAL_HELPER_GLSL}`)
      .replace("#include <dithering_fragment>", `if (uCmsVisual.x <= 0.005) discard;\nif (uCmsVisual.y < 0.999) {\n  float rv = cmsEvalRevealCoord(vCmsLocalPos, uCmsBoundsMin, uCmsBoundsMax, uCmsVisual.w);\n  if (rv > uCmsVisual.y) discard;\n  float edgeBand = smoothstep(uCmsVisual.y - 0.045, uCmsVisual.y, rv);\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.22, 0.78, 0.98), edgeBand * 0.65);\n}\ngl_FragColor.rgb += vec3(0.18, 0.72, 1.0) * uCmsVisual.z * 0.85;\ngl_FragColor.a *= uCmsVisual.x;\n#include <dithering_fragment>`);
  };
  material.needsUpdate = true;
}
