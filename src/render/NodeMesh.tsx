import { buildPart } from "../contracts/shared/mesh.mjs";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { encodeRevealAxis, type EngineFrame, type MaterialSpec, type NodeSpec, type NodeTransformOverride } from "../contracts/ir";
import { applyNodeVisualHook, isNodeClippedByCutaway } from "./shaders/hardSurfaceVisualHook";
import { resolveColormapDef, sampleScalarFieldRgb } from "./shaders/colormapUtils";
import { getAllPackColormapsMap } from "../packs";
import { assetRegistry } from "../import";
import { FLOW_TUBE_FRAGMENT, FLOW_TUBE_VERTEX } from "./shaders/flowTubeShader";
import { FLUID_FRAGMENT, FLUID_VERTEX } from "./shaders/fluidShaders";
import { buildPipeCurve, extractPipeSplineConfig } from "./splineBuilder";

interface Props { dense?: boolean; node: NodeSpec; materials: Map<string, MaterialSpec>; params: Record<string, number>; simTimeS: number; frameRef?: React.MutableRefObject<EngineFrame | null>; transformOverride?: NodeTransformOverride; explodeFactor: number; clipPlane?: THREE.Plane | null; clipPlanes?: THREE.Plane[]; cutawayAffectMask?: number; capFillEnabled: boolean; clayMode?: boolean; creaseEdges?: boolean; shadowsEnabled?: boolean; selected: boolean; selectedWaypointIndex: number | null; onSelect: (id: string) => void; onSelectWaypoint: (nodeId: string, idx: number) => void; registerObjectRef: (id: string, obj: THREE.Object3D | null) => void; registerWaypointRef: (key: string, obj: THREE.Object3D | null) => void; children?: ReactNode; }
class HelixCurve extends THREE.Curve<THREE.Vector3> { constructor(private radius: number, private height: number, private turns: number) { super(); } getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 { const a = t * Math.PI * 2 * this.turns; return target.set(Math.cos(a) * this.radius, (t - 0.5) * this.height, Math.sin(a) * this.radius); } }

export function NodeMesh({ dense, node, materials, params, simTimeS, frameRef, transformOverride, explodeFactor, clipPlane = null, clipPlanes, cutawayAffectMask, capFillEnabled, clayMode = false, creaseEdges = false, shadowsEnabled = true, selected, selectedWaypointIndex, onSelect, onSelectWaypoint, registerObjectRef, registerWaypointRef, children }: Props) {
  const matSpec = node.material_id ? materials.get(node.material_id) : undefined, geomCfg = (node.geom ?? {}) as Record<string, unknown>;
  const fluidMatRef = useRef<THREE.ShaderMaterial | null>(null), flowMatRef = useRef<THREE.ShaderMaterial | null>(null), groupRef = useRef<THREE.Group | null>(null);
  const visualUniform = useMemo(() => ({ value: new THREE.Vector4(1, node.reveal?.progress ?? 1, 0, encodeRevealAxis(node.reveal?.axis)) }), [node.id]);
  useEffect(() => { visualUniform.value.set(1, node.reveal?.progress ?? 1, 0, encodeRevealAxis(node.reveal?.axis)); }, [node.reveal?.progress, node.reveal?.axis, visualUniform]);
  useEffect(() => { if (groupRef.current) groupRef.current.userData.visualUniform = visualUniform; registerObjectRef(node.id, groupRef.current); return () => registerObjectRef(node.id, null); }, [node.id, registerObjectRef, visualUniform]);
  const visible = useMemo(() => (!node.visible ? false : node.bindings?.visible_when_param ? (params[node.bindings.visible_when_param] ?? 0) >= (node.bindings.visible_threshold ?? 0.5) : true), [node, params]);
  const importedBundle = node.kind === "imported_mesh" && node.asset_id ? assetRegistry.get(node.asset_id) : undefined;
  const { triGeo, lineGeo, ptGeo } = useMemo(() => {
    if (node.kind !== "imported_mesh" || !importedBundle) return { triGeo: null, lineGeo: null, ptGeo: null };
    let triGeo: THREE.BufferGeometry | null = null, lineGeo: THREE.BufferGeometry | null = null, ptGeo: THREE.BufferGeometry | null = null;
    if (importedBundle.positions.length >= 9) { triGeo = new THREE.BufferGeometry(); triGeo.setAttribute("position", new THREE.BufferAttribute(importedBundle.positions, 3)); if (importedBundle.indices && importedBundle.indices.length >= 3) triGeo.setIndex(new THREE.BufferAttribute(importedBundle.indices, 1)); if (importedBundle.normals && importedBundle.normals.length === importedBundle.positions.length) triGeo.setAttribute("normal", new THREE.BufferAttribute(importedBundle.normals, 3)); else triGeo.computeVertexNormals(); }
    if (importedBundle.lines.length >= 6) { lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute("position", new THREE.BufferAttribute(importedBundle.lines, 3)); }
    if (importedBundle.points.length >= 3) { ptGeo = new THREE.BufferGeometry(); ptGeo.setAttribute("position", new THREE.BufferAttribute(importedBundle.points, 3)); }
    return { triGeo, lineGeo, ptGeo };
  }, [node.kind, importedBundle]);
  useEffect(() => () => { triGeo?.dispose(); lineGeo?.dispose(); ptGeo?.dispose(); }, [triGeo, lineGeo, ptGeo]);

  const pipeCfg = useMemo(() => (node.kind === "tube" ? extractPipeSplineConfig(node.geom) : null), [node.kind, node.geom]);
  const controlPolyGeo = useMemo(() => { if (!pipeCfg || !selected || pipeCfg.points.length < 2) return null; const flat = new Float32Array(pipeCfg.points.length * 3); pipeCfg.points.forEach((p, i) => { flat[i * 3] = p[0]; flat[i * 3 + 1] = p[1]; flat[i * 3 + 2] = p[2]; }); const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(flat, 3)); return g; }, [pipeCfg, selected]);
  const controlPolyMat = useMemo(() => new THREE.LineBasicMaterial({ color: "#fbbf24", transparent: true, opacity: 0.45 }), []);
  const controlPolyLine = useMemo(() => (controlPolyGeo ? new THREE.Line(controlPolyGeo, controlPolyMat) : null), [controlPolyGeo, controlPolyMat]);
  useEffect(() => () => { controlPolyGeo?.dispose(); }, [controlPolyGeo]);
  useEffect(() => () => { controlPolyMat.dispose(); }, [controlPolyMat]);

  const isCylinderFluid = node.kind === "fluid_volume" && (geomCfg.container_shape === "cylinder_x" || typeof geomCfg.vessel_radius === "number");
  const fluidRadius = typeof geomCfg.vessel_radius === "number" ? Math.max(0.05, geomCfg.vessel_radius) : (typeof geomCfg.max_height === "number" ? Math.max(0.05, geomCfg.max_height * 0.5) : 1.0);
  const fluidLength = typeof geomCfg.width === "number" ? Math.max(0.1, geomCfg.width) : 2.0;
  const fluidTanHalfLen = typeof geomCfg.tan_half_len === "number" ? Math.max(0, geomCfg.tan_half_len) : fluidLength * 0.5;

  // Keep the full mesh on selected parts. Small repeated shells otherwise
  // multiply the transparent and stencil draw cost in dense assemblies.
  const compact = dense && !selected && Math.max(...node.scale.map(Math.abs)) <= 0.125;
  const geometry = useMemo(() => {
    if (node.kind === "imported_mesh" || node.kind === "group") return null;
    const num = (k: string, d: number) => (typeof geomCfg[k] === "number" && Number.isFinite(geomCfg[k] as number) ? (geomCfg[k] as number) : d);
    switch (node.kind) {
      case "shared_mesh": {
        // The IR node owns translation. The shared kernel bakes only the linear transform.
        const part = buildPart(geomCfg);
        const mesh = new THREE.BufferGeometry();
        mesh.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
        mesh.setAttribute("normal", new THREE.BufferAttribute(part.normals, 3));
        mesh.setIndex(new THREE.BufferAttribute(part.indices, 1));
        return mesh;
      }
      case "cylinder": {
        const rT = num("radius_top", num("radius", 0.3)), rB = num("radius_bottom", num("radius", 0.3)), h = num("height", 1), cyl = new THREE.CylinderGeometry(rT, rB, h, 28, 1, false);
        const ecc = geomCfg.eccentric_offset as [number, number] | undefined;
        if (Array.isArray(ecc) && (Math.abs(ecc[0]) > 1e-5 || Math.abs(ecc[1]) > 1e-5)) { const pa = cyl.getAttribute("position") as THREE.BufferAttribute, hh = Math.max(h * 0.5, 1e-5); for (let i = 0; i < pa.count; i++) { const f = (pa.getY(i) + hh) / (2 * hh); pa.setX(i, pa.getX(i) + ecc[0] * f); pa.setZ(i, pa.getZ(i) + ecc[1] * f); } pa.needsUpdate = true; cyl.computeVertexNormals(); }
        return cyl;
      }
      case "revolve_profile": { const prof = Array.isArray(geomCfg.profile) ? (geomCfg.profile as [number, number][]) : [[0.2, -1], [0.8, 0], [0.8, 1]]; const lathe = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(Math.max(0.001, p[0]), p[1])), Math.max(12, Math.min(96, Math.round(num("segments", 36)))), (num("phi_start_deg", 0) * Math.PI) / 180, (Math.max(5, Math.min(360, num("phi_length_deg", 360))) * Math.PI) / 180); lathe.computeVertexNormals(); return lathe; }
      case "extrude_profile": { const raw = Array.isArray(geomCfg.shape) ? (geomCfg.shape as [number, number][]) : [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], sh = new THREE.Shape(); raw.forEach((p, i) => { if (i === 0) sh.moveTo(p[0], p[1]); else sh.lineTo(p[0], p[1]); }); sh.closePath(); if (Array.isArray(geomCfg.holes)) for (const hp of geomCfg.holes as [number, number][][]) { if (hp.length < 3) continue; const h = new THREE.Path(); hp.forEach((p, i) => { if (i === 0) h.moveTo(p[0], p[1]); else h.lineTo(p[0], p[1]); }); h.closePath(); sh.holes.push(h); } const bevel = Math.max(0, num("bevel", 0)); return new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.005, num("depth", 0.1)), bevelEnabled: bevel > 1e-4, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }); }
      case "capsule": return new THREE.CapsuleGeometry(num("radius", 1.2), num("length", 3.5), compact ? 4 : 16, compact ? 12 : 36);
      case "plate": return new THREE.BoxGeometry(num("width", 0.15), num("height", 1.5), num("depth", 1.5));
      case "torus": return new THREE.TorusGeometry(num("radius", 0.8), num("tube", 0.15), 16, 40);
      case "tube": { const c = pipeCfg ?? extractPipeSplineConfig(node.geom); return new THREE.TubeGeometry(buildPipeCurve(c), c.tubularSegments, c.radius, 18, c.closed); }
      case "coil": return new THREE.TubeGeometry(new HelixCurve(num("radius", 0.2), num("height", 0.7), num("turns", 5)), 72, Math.max(0.008, num("wire_radius", 0.04)), 10, false);
      case "mesh_grid": return new THREE.BoxGeometry(num("width", 1), num("height", 1), num("depth", 1), 6, 8, 8);
      case "box": return new THREE.BoxGeometry(num("width", 1), num("height", 1), num("depth", 1));
      case "fluid_volume": return isCylinderFluid ? new THREE.BoxGeometry(fluidLength, 1, 1, 48, 10, 14) : new THREE.BoxGeometry(num("width", 2), num("max_height", 2), num("depth", 1.5), 16, 2, 4);
      default: return new THREE.BoxGeometry(1, 1, 1);
    }
  }, [node.kind, pipeCfg, node.geom, isCylinderFluid, fluidLength, compact]);
  useEffect(() => () => { geometry?.dispose(); }, [geometry]);

  const edgeGeo = useMemo(() => (geometry && (creaseEdges || matSpec?.edge_outline) && node.kind !== "fluid_volume" ? new THREE.EdgesGeometry(geometry, 28) : null), [geometry, creaseEdges, matSpec?.edge_outline, node.kind]);
  useEffect(() => () => { edgeGeo?.dispose(); }, [edgeGeo]);
  const localBounds = useMemo(() => { const g = node.kind === "imported_mesh" ? triGeo : geometry; if (!g) return { min: new THREE.Vector3(-0.5, -0.5, -0.5), max: new THREE.Vector3(0.5, 0.5, 0.5) }; g.computeBoundingBox(); return { min: g.boundingBox?.min.clone() ?? new THREE.Vector3(-0.5, -0.5, -0.5), max: g.boundingBox?.max.clone() ?? new THREE.Vector3(0.5, 0.5, 0.5) }; }, [geometry, triGeo, node.kind]);
  const activeFlowSpeed = (matSpec?.flow_speed ?? 1.2) * (node.bindings?.flow_param ? (params[node.bindings.flow_param] ?? 1.0) : 1.0);
  const meniscusHex = typeof geomCfg.meniscus_color === "string" && /^#[0-9a-fA-F]{6}$/.test(geomCfg.meniscus_color) ? geomCfg.meniscus_color : "#f0f9ff";
  const baseColorScratch = useMemo(() => new THREE.Color(), []);
  const fieldColorScratch = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }) => {
    const liveParams = frameRef?.current?.params ?? params;
    const liveFlow = (matSpec?.flow_speed ?? 1.2) * (node.bindings?.flow_param ? (liveParams[node.bindings.flow_param] ?? 1.0) : 1.0);
    const t = frameRef?.current?.sim_time_s ?? clock.getElapsedTime();
    const fieldPid = node.bindings?.field_param;
    const fieldVal = fieldPid ? liveParams[fieldPid] : undefined;
    const hasFieldTint = Boolean(fieldPid && typeof fieldVal === "number" && Number.isFinite(fieldVal) && !selected && !clayMode);
    if (hasFieldTint && typeof fieldVal === "number") {
      const cmap = resolveColormapDef(node.bindings?.field_colormap, getAllPackColormapsMap());
      const [fr, fg, fb] = sampleScalarFieldRgb(
        fieldVal,
        node.bindings?.field_min ?? cmap.minDefault ?? 0,
        node.bindings?.field_max ?? cmap.maxDefault ?? 100,
        cmap,
      );
      fieldColorScratch.setRGB(fr, fg, fb);
    }
    const fieldStrength = Math.max(0, Math.min(1, node.bindings?.field_strength ?? 0.72));
    if (stdMat && !selected && !clayMode && fieldPid) {
      baseColorScratch.set(matSpec?.color ?? "#94a3b8");
      if (hasFieldTint) baseColorScratch.lerp(fieldColorScratch, fieldStrength);
      stdMat.color.copy(baseColorScratch);
    }
    if (fluidMatRef.current) {
      const bFrac = node.bindings?.base_level_param ? (liveParams[node.bindings.base_level_param] ?? 0) : (typeof geomCfg.bottom_frac === "number" ? geomCfg.bottom_frac : 0);
      const tFrac = node.bindings?.fill_param ? (liveParams[node.bindings.fill_param] ?? 0.5) : (typeof geomCfg.top_frac === "number" ? geomCfg.top_frac : 0.5);
      const turb = node.bindings?.turbulence_param ? (liveParams[node.bindings.turbulence_param] ?? 0.5) : (typeof geomCfg.turbulence === "number" ? geomCfg.turbulence : 0.65);
      const u = fluidMatRef.current.uniforms;
      u.uTime.value = t;
      u.uWaveAmp.value = matSpec?.wave_amp ?? 0.04;
      u.uWaveSpeed.value = matSpec?.wave_speed ?? 1;
      u.uOpacity.value = matSpec?.opacity ?? 0.8;
      baseColorScratch.set(selected ? "#38bdf8" : (matSpec?.color ?? "#38bdf8"));
      if (hasFieldTint) baseColorScratch.lerp(fieldColorScratch, fieldStrength);
      u.uBaseColor.value.copy(baseColorScratch);
      u.uMeniscusColor.value.set(meniscusHex);
      u.uCylinderMode.value = isCylinderFluid ? 1 : 0;
      u.uRadius.value = fluidRadius;
      u.uLength.value = fluidLength;
      u.uTanHalfLen.value = fluidTanHalfLen;
      u.uBottomFrac.value = Math.max(0, Math.min(0.95, bFrac));
      u.uTopFrac.value = Math.max(0.02, Math.min(0.99, tFrac));
      u.uTurbulence.value = Math.max(0, Math.min(2.0, turb));
      u.uSelected.value = selected ? 1 : 0;
    }
    if (flowMatRef.current) {
      flowMatRef.current.uniforms.uTime.value = t;
      flowMatRef.current.uniforms.uFlowSpeed.value = liveFlow;
      flowMatRef.current.uniforms.uOpacity.value = matSpec?.opacity ?? 0.92;
      baseColorScratch.set(matSpec?.color ?? "#1e3a5f");
      if (hasFieldTint) baseColorScratch.lerp(fieldColorScratch, fieldStrength);
      flowMatRef.current.uniforms.uBaseColor.value.copy(baseColorScratch);
      flowMatRef.current.uniforms.uFlowColor.value.set(matSpec?.flow_color ?? "#38bdf8");
      flowMatRef.current.uniforms.uSelected.value = selected ? 1 : 0;
    }
  });

  const basePos = transformOverride?.position ?? node.position, baseRot = transformOverride?.rotation_deg ?? node.rotation_deg, baseScale = transformOverride?.scale ?? node.scale;
  const ex = node.explode_vector ? node.explode_vector[0] * explodeFactor : 0, ey = node.explode_vector ? node.explode_vector[1] * explodeFactor : 0, ez = node.explode_vector ? node.explode_vector[2] * explodeFactor : 0;
  const deg2rad = Math.PI / 180;
  const spinDeltaDeg = node.bindings?.spin_param ? simTimeS * (params[node.bindings.spin_param] ?? 0) * (node.bindings.spin_deg_per_s ?? -240) : 0;
  const spinAxis = node.bindings?.spin_axis ?? "z";
  const rot: [number, number, number] = [(baseRot[0] + (spinAxis === "x" ? spinDeltaDeg : 0)) * deg2rad, (baseRot[1] + (spinAxis === "y" ? spinDeltaDeg : 0)) * deg2rad, (baseRot[2] + (spinAxis === "z" ? spinDeltaDeg : 0)) * deg2rad];

  let dynScaleY = 1, dynPosY = basePos[1] + ey;
  if (node.kind === "fluid_volume" && !isCylinderFluid && node.bindings?.fill_param) { const frac = Math.max(0.02, Math.min(1, params[node.bindings.fill_param] ?? 0.4)); const maxH = typeof geomCfg.max_height === "number" ? geomCfg.max_height : 2; dynScaleY = frac; dynPosY = basePos[1] + ey + frac * maxH * 0.5; }
  else if (node.bindings?.compress_param) { dynScaleY = 1 - 0.5 * Math.max(0, Math.min(1, params[node.bindings.compress_param] ?? 0)); }
  const emissiveBoost = node.bindings?.emissive_param ? Math.max(0.05, Math.min(1, params[node.bindings.emissive_param] ?? 0)) * 2.5 : 0;
  const resolvedPlanes = clipPlanes ?? (clipPlane ? [clipPlane] : []);
  const isClipped = isNodeClippedByCutaway(node.clippable, node.clip_mask, cutawayAffectMask);
  const clippingPlanes = isClipped && resolvedPlanes.length > 0 ? resolvedPlanes : [];
  const useStencilCap = Boolean(capFillEnabled && isClipped && resolvedPlanes.length === 1 && (geometry || triGeo) && node.kind !== "fluid_volume"), stencilGeo = node.kind === "imported_mesh" ? triGeo : geometry;
  const stencilRef = useRef<THREE.Group>(null);
  const sphere = useMemo(() => new THREE.Sphere(), []);
  useFrame(() => {
    // Off-plane geometry cannot contribute a cap. Test the transformed
    // bounding sphere each frame so moving parts and cut planes stay live.
    const stencil = stencilRef.current;
    if (!stencil || !stencilGeo || !groupRef.current || !clippingPlanes[0]) return;
    if (!stencilGeo.boundingSphere) stencilGeo.computeBoundingSphere();
    groupRef.current.updateWorldMatrix(true, false);
    sphere.copy(stencilGeo.boundingSphere!).applyMatrix4(groupRef.current.matrixWorld);
    stencil.visible = clippingPlanes[0].intersectsSphere(sphere);
  });
  const useFlowShader = Boolean(matSpec?.flow_stripe && (node.kind === "tube" || node.kind === "extrude_profile" || node.kind === "box" || node.kind === "plate" || node.kind === "cylinder"));
  const needsVisualHook = Boolean(node.reveal || node.bindings?.reveal_param || node.bindings?.opacity_param || node.bindings?.emissive_param);
  const stdMat = useMemo(() => {
    if (!geometry || node.kind === "fluid_volume" || useFlowShader) return null;
    const m = new THREE.MeshStandardMaterial({ color: clayMode ? "#e2e8f0" : (matSpec?.color ?? "#94a3b8"), metalness: clayMode ? 0.05 : (matSpec?.metalness ?? 0.5), roughness: clayMode ? 0.86 : (matSpec?.roughness ?? 0.4), opacity: matSpec?.opacity ?? 1, transparent: (matSpec?.opacity ?? 1) < 0.99 || Boolean(node.bindings?.opacity_param), wireframe: matSpec?.preset === "mesh", emissive: new THREE.Color(selected ? "#0284c7" : (matSpec?.emissive ?? "#000000")), emissiveIntensity: selected ? 0.35 : (matSpec?.preset === "emissive" ? emissiveBoost : 0), side: isClipped || node.kind === "revolve_profile" || needsVisualHook ? THREE.DoubleSide : THREE.FrontSide, clippingPlanes });
    if (needsVisualHook) applyNodeVisualHook(m, visualUniform, localBounds.min, localBounds.max);
    return m;
  }, [geometry, node.kind, useFlowShader, clayMode, matSpec, selected, emissiveBoost, isClipped, clippingPlanes, needsVisualHook, visualUniform, localBounds]);
  useEffect(() => () => { stdMat?.dispose(); }, [stdMat]);

  if (!visible) return null;

  return (
    <group ref={groupRef} position={[basePos[0] + ex, dynPosY, basePos[2] + ez]} rotation={rot} scale={[baseScale[0], baseScale[1] * dynScaleY, baseScale[2]]} onClick={(e) => { e.stopPropagation(); onSelect(node.id); }}>
      {useStencilCap && stencilGeo && (<group ref={stencilRef}><mesh geometry={stencilGeo} renderOrder={1}><meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.BackSide} clippingPlanes={clippingPlanes} stencilWrite stencilFunc={THREE.AlwaysStencilFunc} stencilFail={THREE.IncrementWrapStencilOp} stencilZFail={THREE.IncrementWrapStencilOp} stencilZPass={THREE.IncrementWrapStencilOp} /></mesh><mesh geometry={stencilGeo} renderOrder={2}><meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.FrontSide} clippingPlanes={clippingPlanes} stencilWrite stencilFunc={THREE.AlwaysStencilFunc} stencilFail={THREE.DecrementWrapStencilOp} stencilZFail={THREE.DecrementWrapStencilOp} stencilZPass={THREE.DecrementWrapStencilOp} /></mesh></group>)}
      {node.kind === "imported_mesh" && (<>{triGeo && <mesh geometry={triGeo} renderOrder={3}><meshStandardMaterial color={selected ? "#38bdf8" : (matSpec?.color ?? "#cbd5e1")} metalness={matSpec?.metalness ?? 0.62} roughness={matSpec?.roughness ?? 0.35} opacity={matSpec?.opacity ?? 1} transparent={(matSpec?.opacity ?? 1) < 0.99} side={THREE.DoubleSide} clippingPlanes={clippingPlanes} /></mesh>}{lineGeo && <lineSegments geometry={lineGeo}><lineBasicMaterial color={selected ? "#38bdf8" : "#22d3ee"} /></lineSegments>}{ptGeo && <points geometry={ptGeo}><pointsMaterial color={selected ? "#fbbf24" : "#f59e0b"} size={0.09} sizeAttenuation /></points>}</>)}
      {geometry && node.kind === "fluid_volume" && (
        <mesh geometry={geometry} renderOrder={4}>
          <shaderMaterial
            key={`fluid_${clippingPlanes.length}_${isCylinderFluid ? 1 : 0}`}
            ref={fluidMatRef}
            vertexShader={FLUID_VERTEX}
            fragmentShader={FLUID_FRAGMENT}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            clipping={clippingPlanes.length > 0}
            clippingPlanes={clippingPlanes}
            uniforms={{
              uTime: { value: 0 },
              uWaveAmp: { value: matSpec?.wave_amp ?? 0.04 },
              uWaveSpeed: { value: matSpec?.wave_speed ?? 1 },
              uBaseColor: { value: new THREE.Color(selected ? "#38bdf8" : (matSpec?.color ?? "#38bdf8")) },
              uMeniscusColor: { value: new THREE.Color(meniscusHex) },
              uOpacity: { value: matSpec?.opacity ?? 0.8 },
              uCylinderMode: { value: isCylinderFluid ? 1 : 0 },
              uRadius: { value: fluidRadius },
              uLength: { value: fluidLength },
              uTanHalfLen: { value: fluidTanHalfLen },
              uBottomFrac: { value: typeof geomCfg.bottom_frac === "number" ? geomCfg.bottom_frac : 0 },
              uTopFrac: { value: typeof geomCfg.top_frac === "number" ? geomCfg.top_frac : 0.5 },
              uTurbulence: { value: typeof geomCfg.turbulence === "number" ? geomCfg.turbulence : 0.65 },
              uSelected: { value: selected ? 1 : 0 },
            }}
          />
        </mesh>
      )}
      {geometry && useFlowShader && (
        <mesh geometry={geometry} renderOrder={3}>
          <shaderMaterial
            key={`flow_${clippingPlanes.length}`}
            ref={flowMatRef}
            vertexShader={FLOW_TUBE_VERTEX}
            fragmentShader={FLOW_TUBE_FRAGMENT}
            transparent={(matSpec?.opacity ?? 1) < 0.99}
            side={THREE.DoubleSide}
            clipping={clippingPlanes.length > 0}
            clippingPlanes={clippingPlanes}
            uniforms={{
              uTime: { value: 0 },
              uFlowSpeed: { value: activeFlowSpeed },
              uOpacity: { value: matSpec?.opacity ?? 0.92 },
              uBaseColor: { value: new THREE.Color(matSpec?.color ?? "#1e3a5f") },
              uFlowColor: { value: new THREE.Color(matSpec?.flow_color ?? "#38bdf8") },
              uSelected: { value: selected ? 1 : 0 },
            }}
          />
        </mesh>
      )}
      {geometry && stdMat && node.kind !== "fluid_volume" && !useFlowShader && <mesh geometry={geometry} material={stdMat} castShadow={shadowsEnabled && (matSpec?.opacity ?? 1) > 0.6} receiveShadow={shadowsEnabled} renderOrder={3} />}
      {edgeGeo && <lineSegments geometry={edgeGeo} renderOrder={4}><lineBasicMaterial color={selected ? "#38bdf8" : "#1e293b"} transparent opacity={0.55} clippingPlanes={clippingPlanes} /></lineSegments>}
      {selected && pipeCfg && (<group>{controlPolyLine && <primitive object={controlPolyLine} />}{pipeCfg.points.map((pt, i) => <mesh key={`${node.id}::${i}`} ref={(el) => registerWaypointRef(`${node.id}::${i}`, el)} position={[pt[0], pt[1], pt[2]]} onClick={(e) => { e.stopPropagation(); onSelectWaypoint(node.id, i); }}><sphereGeometry args={[Math.max(pipeCfg.radius * 0.72, 0.14), 14, 14]} /><meshBasicMaterial color={selectedWaypointIndex === i ? "#ffffff" : "#fbbf24"} /></mesh>)}</group>)}
      {children}
    </group>
  );
}
