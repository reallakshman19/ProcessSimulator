import { useMemo } from "react";
import * as THREE from "three";
import { SECTION_CAP_FRAGMENT, SECTION_CAP_VERTEX } from "./shaders/sectionCapShader";
export function SectionCapLayer({ enabled, axis, offset, invert, capColor, capHatch }: { enabled: boolean; axis: "x" | "y" | "z"; offset: number; invert: boolean; capColor: string; capHatch: boolean }) {
  const { position, rotation } = useMemo(() => {
    const sign = invert ? 1 : -1, coord = -offset / sign;
    if (axis === "x") return { position: [coord, 0, 0] as [number, number, number], rotation: [0, sign > 0 ? Math.PI / 2 : -Math.PI / 2, 0] as [number, number, number] };
    if (axis === "y") return { position: [0, coord, 0] as [number, number, number], rotation: [sign > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0] as [number, number, number] };
    return { position: [0, 0, coord] as [number, number, number], rotation: [0, sign > 0 ? 0 : Math.PI, 0] as [number, number, number] };
  }, [axis, offset, invert]);
  const uniforms = useMemo(() => ({ uCapColor: { value: new THREE.Color(capColor) }, uHatchEnabled: { value: capHatch ? 1 : 0 }, uHatchScale: { value: 4.5 } }), [capColor, capHatch]);
  if (!enabled) return null;
  return <mesh position={position} rotation={rotation} renderOrder={6} frustumCulled={false}><planeGeometry args={[28, 28]} /><shaderMaterial vertexShader={SECTION_CAP_VERTEX} fragmentShader={SECTION_CAP_FRAGMENT} uniforms={uniforms} side={THREE.DoubleSide} depthWrite={false} stencilWrite stencilRef={0} stencilFunc={THREE.NotEqualStencilFunc} stencilFail={THREE.ReplaceStencilOp} stencilZFail={THREE.ReplaceStencilOp} stencilZPass={THREE.ReplaceStencilOp} /></mesh>;
}
