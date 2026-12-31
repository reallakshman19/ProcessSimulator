import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { encodeRevealAxis, type MaterialSpec, type NodeSpec } from "../contracts/ir";
import { applyInstancedVisualHook, isNodeClippedByCutaway } from "./shaders/hardSurfaceVisualHook";

export interface InstancedSlotRef { mesh: THREE.InstancedMesh; index: number; visualAttr: THREE.InstancedBufferAttribute; }
interface Props { nodes: NodeSpec[]; materials: Map<string, MaterialSpec>; clipPlanes: THREE.Plane[]; cutawayAffectMask?: number; clayMode?: boolean; shadowsEnabled?: boolean; onSelect: (id: string) => void; registerInstancedRef: (nodeId: string, entry: InstancedSlotRef | null) => void; }

function buildPrimitiveGeometry(node: NodeSpec): THREE.BufferGeometry {
  const g = (node.geom ?? {}) as Record<string, unknown>;
  const num = (k: string, d: number) => (typeof g[k] === "number" && Number.isFinite(g[k] as number) ? (g[k] as number) : d);
  let geo: THREE.BufferGeometry;
  switch (node.kind) {
    case "cylinder": geo = new THREE.CylinderGeometry(num("radius_top", num("radius", 0.25)), num("radius_bottom", num("radius", 0.25)), num("height", 1), 24); break;
    case "capsule": geo = new THREE.CapsuleGeometry(num("radius", 0.5), num("length", 1.5), 12, 24); break;
    case "torus": geo = new THREE.TorusGeometry(num("radius", 0.5), num("tube", 0.1), 12, 32); break;
    case "plate": geo = new THREE.BoxGeometry(num("width", 0.15), num("height", 1.5), num("depth", 1.5)); break;
    default: geo = new THREE.BoxGeometry(num("width", 1), num("height", 1), num("depth", 1)); break;
  }
  geo.computeBoundingBox();
  return geo;
}

export function InstancedBucketLayer({ nodes, materials, clipPlanes, cutawayAffectMask, clayMode, shadowsEnabled = true, onSelect, registerInstancedRef }: Props) {
  const buckets = useMemo(() => {
    const grouped = new Map<string, NodeSpec[]>();
    for (const n of nodes) {
      if (!n.instance_key) continue;
      const clipped = isNodeClippedByCutaway(n.clippable, n.clip_mask, cutawayAffectMask) ? "1" : "0";
      const fullKey = `${n.instance_key}::clip${clipped}`;
      const arr = grouped.get(fullKey) ?? []; arr.push(n); grouped.set(fullKey, arr);
    }
    const tmpMat = new THREE.Matrix4(), tmpPos = new THREE.Vector3(), tmpQuat = new THREE.Quaternion(), tmpEuler = new THREE.Euler(), tmpScale = new THREE.Vector3(), d2r = Math.PI / 180;
    return Array.from(grouped.entries()).map(([key, items]) => {
      const sample = items[0], matSpec = sample.material_id ? materials.get(sample.material_id) : undefined, geo = buildPrimitiveGeometry(sample);
      const bMin = geo.boundingBox?.min.clone() ?? new THREE.Vector3(-0.5, -0.5, -0.5), bMax = geo.boundingBox?.max.clone() ?? new THREE.Vector3(0.5, 0.5, 0.5);
      const visArr = new Float32Array(items.length * 4);
      items.forEach((nd, idx) => { visArr[idx * 4 + 0] = 1.0; visArr[idx * 4 + 1] = nd.reveal?.progress ?? 1.0; visArr[idx * 4 + 2] = 0.0; visArr[idx * 4 + 3] = encodeRevealAxis(nd.reveal?.axis); });
      const visualAttr = new THREE.InstancedBufferAttribute(visArr, 4); visualAttr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("aInstanceVisual", visualAttr);
      const clipped = isNodeClippedByCutaway(sample.clippable, sample.clip_mask, cutawayAffectMask), hasOpacityBinding = items.some((n) => Boolean(n.bindings?.opacity_param));
      const mat = new THREE.MeshStandardMaterial({ color: clayMode ? "#e2e8f0" : (matSpec?.color ?? "#94a3b8"), metalness: clayMode ? 0.05 : (matSpec?.metalness ?? 0.18), roughness: clayMode ? 0.85 : (matSpec?.roughness ?? 0.72), opacity: matSpec?.opacity ?? 1, transparent: (matSpec?.opacity ?? 1) < 0.99 || hasOpacityBinding, clippingPlanes: clipped ? clipPlanes : [], side: clipped ? THREE.DoubleSide : THREE.FrontSide });
      applyInstancedVisualHook(mat, bMin, bMax);
      const mesh = new THREE.InstancedMesh(geo, mat, items.length); mesh.castShadow = shadowsEnabled; mesh.receiveShadow = shadowsEnabled; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      items.forEach((nd, idx) => { tmpPos.set(...nd.position); tmpEuler.set(nd.rotation_deg[0]*d2r, nd.rotation_deg[1]*d2r, nd.rotation_deg[2]*d2r, "XYZ"); tmpQuat.setFromEuler(tmpEuler); tmpScale.set(...nd.scale); tmpMat.compose(tmpPos, tmpQuat, tmpScale); mesh.setMatrixAt(idx, tmpMat); });
      mesh.instanceMatrix.needsUpdate = true;
      return { key, items, geo, mat, mesh, visualAttr };
    });
  }, [nodes, materials, clipPlanes, cutawayAffectMask, clayMode, shadowsEnabled]);

  useEffect(() => {
    for (const b of buckets) b.items.forEach((n, idx) => registerInstancedRef(n.id, { mesh: b.mesh, index: idx, visualAttr: b.visualAttr }));
    return () => { for (const b of buckets) { b.items.forEach((n) => registerInstancedRef(n.id, null)); b.geo.dispose(); b.mat.dispose(); } };
  }, [buckets, registerInstancedRef]);

  return <>{buckets.map((b) => <primitive key={b.key} object={b.mesh} onClick={(e: { stopPropagation: () => void; instanceId?: number }) => { e.stopPropagation(); if (typeof e.instanceId === "number" && b.items[e.instanceId]) onSelect(b.items[e.instanceId].id); }} />)}</>;
}
