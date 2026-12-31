import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { acknowledgePresentation } from "../runtime/framePresentation";
import { Canvas, useFrame, useThree, addAfterEffect } from "@react-three/fiber";
import { OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { NODE_SLAB_STRIDE, unpackNodeSlabFlags, type EngineFrame, type MaterialSpec, type NodeSpec, type Vec3 } from "../contracts/ir";
import { useStudioStore } from "../state/store";
import { CameraPathVisualizer } from "./CameraPathVisualizer";
import { InstancedBucketLayer, type InstancedSlotRef } from "./InstancedBucketLayer";
import { metadataRegistry } from "../import/metadataRegistry";
import { JointPivotOverlay } from "./JointPivotOverlay";
import { NodeMesh } from "./NodeMesh";
import { ParticleLayer } from "./ParticleLayer";
import { SectionCapLayer } from "./SectionCapLayer";
import { SocketOverlay } from "./SocketOverlay";

function FramePresenter({ frameRef }: { frameRef?: React.MutableRefObject<EngineFrame | null> }) {
  const committed = useStudioStore(s => s.frame);
  const drawn = useRef<EngineFrame | null>(null);
  useFrame(() => { drawn.current = frameRef?.current === committed ? committed : null; });
  useEffect(() => addAfterEffect(() => {
    if (drawn.current) acknowledgePresentation(drawn.current);
    drawn.current = null;
  }), []);
  return null;
}

function AnchorProjector() {
  const { camera, size } = useThree(), scene = useStudioStore((s) => s.scene), setProjectedAnchors = useStudioStore((s) => s.setProjectedAnchors);
  const vec = useMemo(() => new THREE.Vector3(), []), skip = useRef(0);
  useFrame(() => {
    if (!scene) return; skip.current = (skip.current + 1) % 2; if (skip.current !== 0) return;
    const out: Record<string, { x: number; y: number; visible: boolean }> = {};
    for (const ann of scene.annotations) {
      vec.set(...ann.anchor).project(camera); out[ann.id] = { x: (vec.x * 0.5 + 0.5) * size.width, y: (-vec.y * 0.5 + 0.5) * size.height, visible: vec.z >= -1 && vec.z <= 1 };
      if (ann.anchor_end) { vec.set(...ann.anchor_end).project(camera); out[`${ann.id}__end`] = { x: (vec.x * 0.5 + 0.5) * size.width, y: (-vec.y * 0.5 + 0.5) * size.height, visible: vec.z >= -1 && vec.z <= 1 }; }
    }
    setProjectedAnchors(out);
  });
  return null;
}

function AuthoredCameraDriver({ cameraPoseRef, frameRef }: { cameraPoseRef: React.MutableRefObject<{ pos: Vec3; target: Vec3 }>; frameRef?: React.MutableRefObject<EngineFrame | null> }) {
  const { camera } = useThree(), cameraMode = useStudioStore((s) => s.cameraMode);
  useFrame(() => {
    cameraPoseRef.current.pos = [camera.position.x, camera.position.y, camera.position.z];
    const frame = frameRef?.current ?? useStudioStore.getState().frame;
    if (cameraMode !== "authored" || !frame) return;
    camera.position.set(...frame.camera_position); camera.lookAt(...frame.camera_target);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - frame.camera_fov_deg) > 0.05) { camera.fov = frame.camera_fov_deg; camera.updateProjectionMatrix(); }
    cameraPoseRef.current.target = [...frame.camera_target];
  });
  return null;
}

function DynamicCutawaySunDriver({ clipPlanes, isBoxCutaway, sunLightRef, baseAzimuthDeg, baseElevationDeg, frameRef }: { clipPlanes: THREE.Plane[]; isBoxCutaway: boolean; sunLightRef: React.MutableRefObject<THREE.DirectionalLight | null>; baseAzimuthDeg: number; baseElevationDeg: number; frameRef?: React.MutableRefObject<EngineFrame | null> }) {
  useFrame(() => {
    const f = frameRef?.current; if (!f) return;
    if (isBoxCutaway && clipPlanes.length === 6) {
      if (f.cutaway_box_min) { clipPlanes[0].constant = -f.cutaway_box_min[0]; clipPlanes[2].constant = -f.cutaway_box_min[1]; clipPlanes[4].constant = -f.cutaway_box_min[2]; }
      if (f.cutaway_box_max) { clipPlanes[1].constant = f.cutaway_box_max[0]; clipPlanes[3].constant = f.cutaway_box_max[1]; clipPlanes[5].constant = f.cutaway_box_max[2]; }
    } else if (!isBoxCutaway && clipPlanes.length === 1 && f.cutaway_offset !== undefined) { clipPlanes[0].constant = f.cutaway_offset; }
    if (sunLightRef.current && (f.sun_azimuth_deg !== undefined || f.sun_elevation_deg !== undefined)) {
      const az = ((f.sun_azimuth_deg ?? baseAzimuthDeg) * Math.PI) / 180, el = ((f.sun_elevation_deg ?? baseElevationDeg) * Math.PI) / 180, r = 18;
      sunLightRef.current.position.set(Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r, Math.cos(el) * Math.cos(az) * r);
    }
  }, -1);
  return null;
}

function NodeSlabDriver({ nodes, nodeSlabRef, nodeSlotIdsRef, frameRef, objectRefs, instancedRefs, draggingGizmo, selectedNodeId }: { nodes: NodeSpec[]; nodeSlabRef?: React.MutableRefObject<Float32Array | null>; nodeSlotIdsRef?: React.MutableRefObject<string[]>; frameRef?: React.MutableRefObject<EngineFrame | null>; objectRefs: React.MutableRefObject<Map<string, THREE.Object3D>>; instancedRefs: React.MutableRefObject<Map<string, InstancedSlotRef>>; draggingGizmo: boolean; selectedNodeId: string | null }) {
  const nodeById = useMemo(() => { const m = new Map<string, NodeSpec>(); for (const n of nodes) m.set(n.id, n); return m; }, [nodes]);
  const worldMat = useMemo(() => new THREE.Matrix4(), []), parentMat = useMemo(() => new THREE.Matrix4(), []), localMat = useMemo(() => new THREE.Matrix4(), []);
  const posScratch = useMemo(() => new THREE.Vector3(), []), quatScratch = useMemo(() => new THREE.Quaternion(), []), sclScratch = useMemo(() => new THREE.Vector3(), []);
  const dirtyMeshes = useMemo(() => new Set<THREE.InstancedMesh>(), []), dirtyVisuals = useMemo(() => new Set<THREE.InstancedBufferAttribute>(), []);
  useFrame(() => {
    const slab = nodeSlabRef?.current, slotIds = nodeSlotIdsRef?.current;
    if (!slab || !slotIds || slotIds.length === 0) return;
    const slotMap = new Map<string, number>(); for (let i = 0; i < slotIds.length; i++) slotMap.set(slotIds[i], i);
    const liveParams = frameRef?.current?.params;
    dirtyMeshes.clear(); dirtyVisuals.clear();
    for (let i = 0; i < slotIds.length; i++) {
      const id = slotIds[i]; if (draggingGizmo && id === selectedNodeId) continue;
      const base = i * NODE_SLAB_STRIDE; if (base + NODE_SLAB_STRIDE > slab.length) break;
      const opacity = slab[base + 16], reveal = slab[base + 17], emissive = slab[base + 18];
      const { visible, revealAxisCode } = unpackNodeSlabFlags(slab[base + 19]);
      worldMat.fromArray(slab, base);
      const inst = instancedRefs.current.get(id);
      if (inst) {
        if (!visible) worldMat.makeScale(0, 0, 0);
        inst.mesh.setMatrixAt(inst.index, worldMat); dirtyMeshes.add(inst.mesh);
        const vArr = inst.visualAttr.array as Float32Array, vOff = inst.index * 4;
        vArr[vOff + 0] = visible ? opacity : 0; vArr[vOff + 1] = reveal; vArr[vOff + 2] = emissive; vArr[vOff + 3] = revealAxisCode;
        dirtyVisuals.add(inst.visualAttr); continue;
      }
      const obj = objectRefs.current.get(id); if (!obj) continue;
      obj.visible = visible;
      const vu = obj.userData.visualUniform as { value: THREE.Vector4 } | undefined;
      if (vu) vu.value.set(visible ? opacity : 0, reveal, emissive, revealAxisCode);
      if (!visible) continue;
      const nd = nodeById.get(id), pid = nd?.parent_id, pSlot = pid ? slotMap.get(pid) : undefined;
      if (pSlot !== undefined) { parentMat.fromArray(slab, pSlot * NODE_SLAB_STRIDE); localMat.copy(parentMat).invert().multiply(worldMat); }
      else localMat.copy(worldMat);
      localMat.decompose(posScratch, quatScratch, sclScratch);
      if (nd?.kind === "fluid_volume" && !(nd.geom?.container_shape === "cylinder_x" || typeof nd.geom?.vessel_radius === "number") && nd.bindings?.fill_param && liveParams) {
        const frac = Math.max(0.02, Math.min(1, liveParams[nd.bindings.fill_param] ?? 0.4));
        const maxH = typeof nd.geom?.max_height === "number" ? nd.geom.max_height : 2;
        sclScratch.y = nd.scale[1] * frac; posScratch.y += frac * maxH * 0.5;
      }
      obj.position.copy(posScratch); obj.quaternion.copy(quatScratch); obj.scale.copy(sclScratch);
    }
    for (const m of dirtyMeshes) m.instanceMatrix.needsUpdate = true;
    for (const a of dirtyVisuals) a.needsUpdate = true;
  }, -1);
  return null;
}

interface BranchProps { dense: boolean; parentId: string | null; childrenMap: Map<string | null, NodeSpec[]>; materials: Map<string, MaterialSpec>; params: Record<string, number>; simTimeS: number; frameRef?: React.MutableRefObject<EngineFrame | null>; explodeFactor: number; clipPlanes: THREE.Plane[]; cutawayAffectMask?: number; capFillEnabled: boolean; clayMode: boolean; creaseEdges: boolean; shadowsEnabled: boolean; selectedNodeId: string | null; selectedWaypointIndex: number | null; onSelect: (id: string) => void; onSelectWaypoint: (nodeId: string, idx: number) => void; registerObjectRef: (id: string, obj: THREE.Object3D | null) => void; registerWaypointRef: (key: string, obj: THREE.Object3D | null) => void; depth?: number; }
function NodeBranch(p: BranchProps) {
  if ((p.depth ?? 0) > 16) return null;
  return <>{(p.childrenMap.get(p.parentId) ?? []).filter((n) => !n.instance_key).map((n) => <NodeMesh dense={p.dense} key={n.id} node={n} materials={p.materials} params={p.params} simTimeS={p.simTimeS} frameRef={p.frameRef} explodeFactor={p.explodeFactor} clipPlanes={p.clipPlanes} cutawayAffectMask={p.cutawayAffectMask} capFillEnabled={p.capFillEnabled} clayMode={p.clayMode} creaseEdges={p.creaseEdges} shadowsEnabled={p.shadowsEnabled} selected={p.selectedNodeId === n.id} selectedWaypointIndex={p.selectedNodeId === n.id ? p.selectedWaypointIndex : null} onSelect={p.onSelect} onSelectWaypoint={p.onSelectWaypoint} registerObjectRef={p.registerObjectRef} registerWaypointRef={p.registerWaypointRef}><NodeBranch {...p} parentId={n.id} depth={(p.depth ?? 0) + 1} /></NodeMesh>)}</>;
}

function StudioEnvironment({ intensity }: { intensity: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    if (intensity <= 0.005) {
      scene.environment = null;
      return;
    }
    let disposed = false;
    try {
      const pmrem = new THREE.PMREMGenerator(gl);
      const room = new RoomEnvironment();
      const rt = pmrem.fromScene(room, 0.04);
      room.dispose();
      pmrem.dispose();
      if (!disposed) {
        scene.environment = rt.texture;
        (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = intensity;
      }
      return () => {
        disposed = true;
        scene.environment = null;
        rt.dispose();
      };
    } catch {
      return undefined;
    }
  }, [gl, scene, intensity]);
  return null;
}

interface InnerProps { slabRef: React.MutableRefObject<Float32Array | null>; nodeSlabRef?: React.MutableRefObject<Float32Array | null>; nodeSlotIdsRef?: React.MutableRefObject<string[]>; frameRef?: React.MutableRefObject<EngineFrame | null>; cameraPoseRef: React.MutableRefObject<{ pos: Vec3; target: Vec3 }>; allowGizmos?: boolean; }
function InnerScene({ dense, slabRef, nodeSlabRef, nodeSlotIdsRef, frameRef, cameraPoseRef, allowGizmos = true }: InnerProps & { dense: boolean }) {
  const scene = useStudioStore((s) => s.scene), cameraMode = useStudioStore((s) => s.cameraMode), showSocketGizmos = useStudioStore((s) => s.showSocketGizmos), wireComposerMode = useStudioStore((s) => s.wireComposerMode), showJointGizmos = useStudioStore((s) => s.showJointGizmos), resolvedSockets = useStudioStore((s) => s.resolvedSockets), selectedSocketFqn = useStudioStore((s) => s.selectedSocketFqn), handleSocketClick = useStudioStore((s) => s.handleSocketClick), showCameraPath = useStudioStore((s) => s.showCameraPath), selectedCamWp = useStudioStore((s) => s.selectedCamWp), setSelectedCamWp = useStudioStore((s) => s.setSelectedCamWp), selectedNodeId = useStudioStore((s) => s.selectedNodeId), setSelectedNodeId = useStudioStore((s) => s.setSelectedNodeId), setInspectedNodeId = useStudioStore((s) => s.setInspectedNodeId), selectedWaypointIndex = useStudioStore((s) => s.selectedWaypointIndex), setSelectedWaypointIndex = useStudioStore((s) => s.setSelectedWaypointIndex), transformMode = useStudioStore((s) => s.transformMode), snapToGrid = useStudioStore((s) => s.snapToGrid), snapStep = useStudioStore((s) => s.snapStep), cutawayOffset = useStudioStore((s) => s.cutawayOffset), cutawayCapFill = useStudioStore((s) => s.cutawayCapFill), cutawayCapColor = useStudioStore((s) => s.cutawayCapColor), cutawayCapHatch = useStudioStore((s) => s.cutawayCapHatch), explodeOverride = useStudioStore((s) => s.explodeOverride), setCameraTrackWaypoint = useStudioStore((s) => s.setCameraTrackWaypoint), setTubeWaypoint = useStudioStore((s) => s.setTubeWaypoint), updateNode = useStudioStore((s) => s.updateNode);
  const objectRefs = useRef<Map<string, THREE.Object3D>>(new Map()), instancedRefs = useRef<Map<string, InstancedSlotRef>>(new Map()), waypointRefs = useRef<Map<string, THREE.Object3D>>(new Map()), camWpRefs = useRef<Map<string, THREE.Object3D>>(new Map()), sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const [draggingGizmo, setDraggingGizmo] = useState(false);
  const registerObjectRef = useCallback((id: string, obj: THREE.Object3D | null) => { if (obj) objectRefs.current.set(id, obj); else objectRefs.current.delete(id); }, []);
  const registerInstancedRef = useCallback((id: string, entry: InstancedSlotRef | null) => { if (entry) instancedRefs.current.set(id, entry); else instancedRefs.current.delete(id); }, []);
  const registerWaypointRef = useCallback((k: string, obj: THREE.Object3D | null) => { if (obj) waypointRefs.current.set(k, obj); else waypointRefs.current.delete(k); }, []);
  const registerCamWpRef = useCallback((k: string, obj: THREE.Object3D | null) => { if (obj) camWpRefs.current.set(k, obj); else camWpRefs.current.delete(k); }, []);
  const handleSelectNode = useCallback((id: string) => {
    setSelectedNodeId(id);
    const st = useStudioStore.getState();
    const nd = st.scene?.nodes.find((n) => n.id === id);
    const hasTelemetry = Boolean(nd?.bindings?.compartment_id || nd?.bindings?.link_id || nd?.bindings?.field_param || nd?.bindings?.fill_param || metadataRegistry.get(id));
    setInspectedNodeId(hasTelemetry || st.activeShell === "architect" ? id : null);
  }, [setSelectedNodeId, setInspectedNodeId]);
  const handleSelectWp = useCallback((nid: string, idx: number) => { if (useStudioStore.getState().selectedNodeId !== nid) setSelectedNodeId(nid); setSelectedWaypointIndex(idx); }, [setSelectedNodeId, setSelectedWaypointIndex]);
  const materials = useMemo(() => { const m = new Map<string, MaterialSpec>(); if (scene) for (const x of scene.materials) m.set(x.id, x); return m; }, [scene]);
  const childrenMap = useMemo(() => { const m = new Map<string | null, NodeSpec[]>(); if (!scene) return m; const valid = new Set(scene.nodes.map((n) => n.id)); for (const n of scene.nodes) { const pid = n.parent_id && valid.has(n.parent_id) ? n.parent_id : null; const a = m.get(pid) ?? []; a.push(n); m.set(pid, a); } return m; }, [scene]);
  const clipPlanes = useMemo<THREE.Plane[]>(() => {
    const cut = scene?.cutaway; if (!cut?.enabled) return [];
    if (cut.mode === "box" && cut.box_min && cut.box_max) {
      const [minX, minY, minZ] = cut.box_min, [maxX, maxY, maxZ] = cut.box_max;
      return [new THREE.Plane(new THREE.Vector3(1, 0, 0), -minX), new THREE.Plane(new THREE.Vector3(-1, 0, 0), maxX), new THREE.Plane(new THREE.Vector3(0, 1, 0), -minY), new THREE.Plane(new THREE.Vector3(0, -1, 0), maxY), new THREE.Plane(new THREE.Vector3(0, 0, 1), -minZ), new THREE.Plane(new THREE.Vector3(0, 0, -1), maxZ)];
    }
    const ax = cut.axis, s = cut.invert ? 1 : -1;
    return [new THREE.Plane(ax === "x" ? new THREE.Vector3(s, 0, 0) : ax === "y" ? new THREE.Vector3(0, s, 0) : new THREE.Vector3(0, 0, s), cutawayOffset)];
  }, [scene?.cutaway, cutawayOffset]);
  const baseAz = scene?.lighting?.sun_azimuth_deg ?? 42, baseEl = scene?.lighting?.sun_elevation_deg ?? 52;
  const sunPos = useMemo<[number, number, number]>(() => {
    if (scene?.lighting?.preset === "daylight") { const az = (baseAz * Math.PI) / 180, el = (baseEl * Math.PI) / 180, r = 18; return [Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r, Math.cos(el) * Math.cos(az) * r]; }
    return [6, 10, 8];
  }, [scene?.lighting?.preset, baseAz, baseEl]);
  if (!scene) return null;
  const shadowSize = dense ? 512 : 2048;
  const baseParams = Object.fromEntries(scene.params.map((p) => [p.id, p.value])), explodeFactor = explodeOverride ?? 0, clayMode = Boolean(scene.lighting?.clay_mode), creaseEdges = Boolean(scene.lighting?.crease_edges || scene.lighting?.preset === "blueprint"), shadowsEnabled = scene.lighting?.shadows !== false, cutawayAffectMask = scene.cutaway.affect_mask, r3 = (n: number) => Math.round(n * 1000) / 1000, rad2deg = 180 / Math.PI;
  const camPosTrack = scene.timeline.tracks.find((t) => t.target === "camera.position"), camTgtTrack = scene.timeline.tracks.find((t) => t.target === "camera.target");
  const camWpKey = selectedCamWp ? `cam::${selectedCamWp.kind}::${selectedCamWp.index}` : null, selCamObj = camWpKey ? camWpRefs.current.get(camWpKey) ?? null : null;
  const wpKey = selectedNodeId && selectedWaypointIndex !== null ? `${selectedNodeId}::${selectedWaypointIndex}` : null, selWpObj = wpKey ? waypointRefs.current.get(wpKey) ?? null : null;
  const selObj = selectedNodeId ? objectRefs.current.get(selectedNodeId) ?? null : null, isBoxCutaway = scene.cutaway.mode === "box";
  return (
    <>
      <StudioEnvironment intensity={scene.lighting?.env_intensity ?? (scene.lighting?.preset === "blueprint" ? 0.15 : 0.45)} />
      <ambientLight intensity={scene.lighting?.preset === "daylight" ? 0.58 : 0.72} />
      <directionalLight key={shadowSize} ref={sunLightRef} position={sunPos} intensity={scene.lighting?.preset === "daylight" ? 1.65 : 1.35} castShadow={shadowsEnabled} shadow-mapSize-width={shadowSize} shadow-mapSize-height={shadowSize} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-camera-near={1} shadow-camera-far={48} shadow-bias={-0.0005} />
      <directionalLight position={[-6, -4, -6]} intensity={0.42} />
      <gridHelper args={[28, 28, "#334155", "#1e293b"]} position={[0, -3.5, 0]} />
      {shadowsEnabled && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -3.51, 0]} receiveShadow><planeGeometry args={[48, 48]} /><shadowMaterial transparent opacity={0.28} /></mesh>}
      <InstancedBucketLayer nodes={scene.nodes} materials={materials} clipPlanes={clipPlanes} cutawayAffectMask={cutawayAffectMask} clayMode={clayMode} shadowsEnabled={shadowsEnabled} onSelect={handleSelectNode} registerInstancedRef={registerInstancedRef} />
      <NodeBranch dense={dense} parentId={null} childrenMap={childrenMap} materials={materials} params={baseParams} simTimeS={0} frameRef={frameRef} explodeFactor={explodeFactor} clipPlanes={clipPlanes} cutawayAffectMask={cutawayAffectMask} capFillEnabled={cutawayCapFill && !isBoxCutaway} clayMode={clayMode} creaseEdges={creaseEdges} shadowsEnabled={shadowsEnabled} selectedNodeId={selectedNodeId} selectedWaypointIndex={selectedNodeId ? selectedWaypointIndex : null} onSelect={handleSelectNode} onSelectWaypoint={handleSelectWp} registerObjectRef={registerObjectRef} registerWaypointRef={registerWaypointRef} />
      <NodeSlabDriver nodes={scene.nodes} nodeSlabRef={nodeSlabRef} nodeSlotIdsRef={nodeSlotIdsRef} frameRef={frameRef} objectRefs={objectRefs} instancedRefs={instancedRefs} draggingGizmo={draggingGizmo} selectedNodeId={selectedNodeId} />
      <DynamicCutawaySunDriver clipPlanes={clipPlanes} isBoxCutaway={isBoxCutaway} sunLightRef={sunLightRef} baseAzimuthDeg={baseAz} baseElevationDeg={baseEl} frameRef={frameRef} />
      <SectionCapLayer enabled={Boolean(scene.cutaway.enabled && !isBoxCutaway && cutawayCapFill)} axis={scene.cutaway.axis} offset={cutawayOffset} invert={scene.cutaway.invert} capColor={cutawayCapColor} capHatch={cutawayCapHatch} />
      {((allowGizmos && showSocketGizmos) || wireComposerMode) && <SocketOverlay sockets={resolvedSockets} selectedSocketFqn={selectedSocketFqn} onSelectSocket={handleSocketClick} />}
      {allowGizmos && showJointGizmos && <JointPivotOverlay nodes={scene.nodes} joints={scene.joints ?? []} selectedNodeId={selectedNodeId} />}
      {allowGizmos && showCameraPath && cameraMode === "orbit" && (camPosTrack || camTgtTrack) && <CameraPathVisualizer posTrack={camPosTrack} tgtTrack={camTgtTrack} pathMode={scene.camera.path_mode ?? "keyframe_linear"} liveCamPos={frameRef?.current?.camera_position} liveCamTarget={frameRef?.current?.camera_target} selectedCamWp={selectedCamWp} onSelectCamWp={setSelectedCamWp} registerCamWpRef={registerCamWpRef} />}
      {allowGizmos && selectedCamWp && selCamObj && cameraMode === "orbit" ? <TransformControls object={selCamObj} mode="translate" translationSnap={snapToGrid ? snapStep : undefined} onMouseDown={() => setDraggingGizmo(true)} onMouseUp={() => { setDraggingGizmo(false); const o = camWpKey ? camWpRefs.current.get(camWpKey) : null; if (o && selectedCamWp) setCameraTrackWaypoint(selectedCamWp.kind, selectedCamWp.index, [r3(o.position.x), r3(o.position.y), r3(o.position.z)]); }} /> : allowGizmos && selectedNodeId && selectedWaypointIndex !== null && selWpObj && cameraMode === "orbit" ? <TransformControls object={selWpObj} mode="translate" translationSnap={snapToGrid ? snapStep : undefined} onMouseDown={() => setDraggingGizmo(true)} onMouseUp={() => { setDraggingGizmo(false); const o = wpKey ? waypointRefs.current.get(wpKey) : null; if (o && selectedNodeId && selectedWaypointIndex !== null) setTubeWaypoint(selectedNodeId, selectedWaypointIndex, [r3(o.position.x), r3(o.position.y), r3(o.position.z)]); }} /> : allowGizmos && selectedNodeId && selObj && cameraMode === "orbit" ? <TransformControls object={selObj} mode={transformMode} translationSnap={snapToGrid ? snapStep : undefined} rotationSnap={snapToGrid ? THREE.MathUtils.degToRad(5) : undefined} scaleSnap={snapToGrid ? 0.05 : undefined} onMouseDown={() => setDraggingGizmo(true)} onMouseUp={() => { setDraggingGizmo(false); const o = objectRefs.current.get(selectedNodeId); if (!o) return; const node = scene.nodes.find((n) => n.id === selectedNodeId); const ex = node?.explode_vector ? node.explode_vector[0] * explodeFactor : 0, ey = node?.explode_vector ? node.explode_vector[1] * explodeFactor : 0, ez = node?.explode_vector ? node.explode_vector[2] * explodeFactor : 0; updateNode(selectedNodeId, { position: [r3(o.position.x - ex), r3(o.position.y - ey), r3(o.position.z - ez)], rotation_deg: [r3(o.rotation.x * rad2deg), r3(o.rotation.y * rad2deg), r3(o.rotation.z * rad2deg)], scale: [r3(o.scale.x), r3(o.scale.y), r3(o.scale.z)] }); }} /> : null}
      <ParticleLayer capacity={scene.solver.particle_capacity} slabRef={slabRef} emitters={scene.emitters} />
      <AuthoredCameraDriver cameraPoseRef={cameraPoseRef} frameRef={frameRef} /><AnchorProjector />
      <FramePresenter frameRef={frameRef} />
      {cameraMode === "orbit" && <OrbitControls makeDefault enabled={!draggingGizmo} enableDamping dampingFactor={0.08} onChange={(ev) => { const ctrl = ev?.target as { target?: THREE.Vector3 } | undefined; if (ctrl?.target) cameraPoseRef.current.target = [ctrl.target.x, ctrl.target.y, ctrl.target.z]; }} />}
    </>
  );
}

export function SceneCanvas({ slabRef, nodeSlabRef, nodeSlotIdsRef, frameRef, cameraPoseRef, allowGizmos = true }: InnerProps) {
  const scene = useStudioStore((s) => s.scene), setSelectedNodeId = useStudioStore((s) => s.setSelectedNodeId), setInspectedNodeId = useStudioStore((s) => s.setInspectedNodeId), [lost, setLost] = useState(false);
  // Limit fill cost while interacting with large scenes. Restore native
  // detail before the export panel reads the drawing buffer dimensions.
  const exporting = useStudioStore(s => s.inspectorTab === "export");
  const dense = !exporting && (scene?.nodes.length ?? 0) >= 128;
  if (lost) return <div className="flex h-full w-full items-center justify-center bg-slate-900 text-amber-300 text-sm p-6">WebGL context lost. Reload viewport.</div>;
  const bg = scene?.lighting?.background && /^#[0-9a-fA-F]{6}$/.test(scene.lighting.background)
    ? scene.lighting.background
    : (scene?.lighting?.preset === "blueprint" ? "#0f172a" : scene?.lighting?.preset === "daylight" ? "#1e293b" : "#0b1220");
  const shadowsEnabled = scene?.lighting?.shadows !== false;
  return <Canvas shadows={shadowsEnabled} dpr={dense ? 0.625 : [1, 2]} gl={{ antialias: true, stencil: true, localClippingEnabled: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }} camera={{ position: scene?.camera.position ?? [0, 1.0, 14.2], fov: scene?.camera.fov_deg ?? 38, near: 0.1, far: 250 }} onPointerMissed={() => { setSelectedNodeId(null); setInspectedNodeId(null); }} onCreated={({ gl }) => { gl.shadowMap.enabled = shadowsEnabled; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); setLost(true); }); gl.domElement.addEventListener("webglcontextrestored", () => setLost(false)); }}><color attach="background" args={[bg]} /><InnerScene dense={dense} slabRef={slabRef} nodeSlabRef={nodeSlabRef} nodeSlotIdsRef={nodeSlotIdsRef} frameRef={frameRef} cameraPoseRef={cameraPoseRef} allowGizmos={allowGizmos} /></Canvas>;
}
