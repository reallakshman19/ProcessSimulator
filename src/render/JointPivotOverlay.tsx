import { useMemo } from "react";
import * as THREE from "three";
import type { KinematicJointSpec, NodeSpec, Vec3 } from "../contracts/ir";

interface Props { nodes: NodeSpec[]; joints: KinematicJointSpec[]; selectedNodeId: string | null; }
function axisQuat(axis: Vec3): THREE.Quaternion {
  const dir = new THREE.Vector3(axis[0], axis[1], axis[2]);
  if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}
export function JointPivotOverlay({ nodes, joints, selectedNodeId }: Props) {
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selNode = selectedNodeId ? nodeMap.get(selectedNodeId) : undefined;
  return (
    <group name="joint_pivot_overlay" renderOrder={10}>
      {selNode?.pivot && (
        <group position={[selNode.position[0] + selNode.pivot[0], selNode.position[1] + selNode.pivot[1], selNode.position[2] + selNode.pivot[2]]}>
          <mesh><octahedronGeometry args={[0.14, 0]} /><meshBasicMaterial color="#facc15" wireframe depthTest={false} /></mesh>
          <mesh><boxGeometry args={[0.5, 0.02, 0.02]} /><meshBasicMaterial color="#ef4444" depthTest={false} /></mesh>
          <mesh><boxGeometry args={[0.02, 0.5, 0.02]} /><meshBasicMaterial color="#22c55e" depthTest={false} /></mesh>
          <mesh><boxGeometry args={[0.02, 0.02, 0.5]} /><meshBasicMaterial color="#38bdf8" depthTest={false} /></mesh>
        </group>
      )}
      {joints.map((j) => {
        if (j.kind === "revolute" || j.kind === "prismatic") {
          const nd = nodeMap.get(j.target_node_id); if (!nd) return null;
          const piv = nd.pivot ?? [0, 0, 0], pos: Vec3 = [nd.position[0] + piv[0], nd.position[1] + piv[1], nd.position[2] + piv[2]];
          return (<group key={j.id} position={pos} quaternion={axisQuat(j.axis)}><mesh><cylinderGeometry args={[0.025, 0.025, 1.35, 10]} /><meshBasicMaterial color={j.kind === "revolute" ? "#22d3ee" : "#f59e0b"} depthTest={false} /></mesh>{j.kind === "revolute" ? <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.38, 0.022, 8, 28]} /><meshBasicMaterial color="#22d3ee" depthTest={false} /></mesh> : <mesh position={[0, 0.72, 0]}><coneGeometry args={[0.09, 0.22, 12]} /><meshBasicMaterial color="#f59e0b" depthTest={false} /></mesh>}</group>);
        }
        if (j.kind === "crank_slider") {
          const cNode = j.crank_node_id ? nodeMap.get(j.crank_node_id) : undefined, org: Vec3 = j.origin ?? cNode?.position ?? [0, 0, 0];
          return (<group key={j.id} position={org}><mesh><torusGeometry args={[j.crank_radius, 0.02, 8, 36]} /><meshBasicMaterial color="#a855f7" transparent opacity={0.75} depthTest={false} /></mesh><mesh position={[j.rod_length * 0.5, 0, 0]}><boxGeometry args={[j.crank_radius * 2 + j.rod_length, 0.025, 0.025]} /><meshBasicMaterial color="#a855f7" transparent opacity={0.5} depthTest={false} /></mesh></group>);
        }
        if (j.kind === "ik_2bone") {
          const uNode = nodeMap.get(j.upper_node_id), org: Vec3 = j.origin ?? uNode?.position ?? [0, 0, 0];
          return (<group key={j.id} position={org} rotation={[0, j.plane === "zy" ? Math.PI / 2 : 0, 0]}><mesh><torusGeometry args={[j.upper_length + j.lower_length, 0.018, 8, 48]} /><meshBasicMaterial color="#34d399" transparent opacity={0.45} depthTest={false} /></mesh><mesh><sphereGeometry args={[0.1, 12, 12]} /><meshBasicMaterial color="#34d399" depthTest={false} /></mesh></group>);
        }
        return null;
      })}
    </group>
  );
}
