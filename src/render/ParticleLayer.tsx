import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PARTICLE_STRIDE, type EmitterSpec } from "../contracts/ir";

type ParticleVisualStyle = "sphere" | "droplet" | "wisp" | "bubble";

interface Props {
  capacity: number;
  slabRef: React.MutableRefObject<Float32Array | null>;
  emitters: EmitterSpec[];
}

function makeRadialTexture(mode: "wisp" | "bubble"): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size * 2 - 1;
      const ny = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(nx, ny);
      const off = (y * size + x) * 4;
      let a = 0;
      let lum = 255;
      if (r <= 1) {
        if (mode === "wisp") {
          a = Math.round(Math.exp(-r * r * 3.4) * (1 - r * r) * 235);
        } else {
          const rim = Math.exp(-Math.pow((r - 0.76) / 0.14, 2));
          const glint = Math.exp(-Math.pow(Math.hypot(nx + 0.34, ny - 0.36) / 0.22, 2));
          a = Math.round(Math.min(1, 0.16 + rim * 0.72 + glint * 0.9) * (1 - Math.pow(r, 8)) * 230);
          lum = Math.round(215 + 40 * glint);
        }
      }
      data[off] = lum;
      data[off + 1] = lum;
      data[off + 2] = lum;
      data[off + 3] = Math.max(0, Math.min(255, a));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function StyleParticleBucket({
  style,
  capacity,
  slabRef,
  phaseInfo,
  hasGlow,
}: {
  style: ParticleVisualStyle;
  capacity: number;
  slabRef: React.MutableRefObject<Float32Array | null>;
  phaseInfo: Map<number, { color: THREE.Color; style: ParticleVisualStyle; lifeS: number; glow: number }>;
  hasGlow: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const { camera } = useThree();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const velDir = useMemo(() => new THREE.Vector3(), []);
  const defaultColor = useMemo(() => new THREE.Color("#e2e8f0"), []);
  const wispTex = useMemo(() => (style === "wisp" ? makeRadialTexture("wisp") : null), [style]);
  const bubbleTex = useMemo(() => (style === "bubble" ? makeRadialTexture("bubble") : null), [style]);

  useEffect(() => () => { wispTex?.dispose(); }, [wispTex]);
  useEffect(() => () => { bubbleTex?.dispose(); }, [bubbleTex]);
  useEffect(() => {
    if (meshRef.current) meshRef.current.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }, [capacity, style]);

  useFrame(() => {
    const mesh = meshRef.current;
    const slab = slabRef.current;
    if (!mesh || !slab || capacity <= 0) return;

    const count = Math.min(capacity, Math.floor(slab.length / PARTICLE_STRIDE));
    for (let i = 0; i < count; i++) {
      const b = i * PARTICLE_STRIDE;
      const sz = slab[b + 6];
      const pid = Math.round(slab[b + 5]);
      const meta = phaseInfo.get(pid);
      const itemStyle = meta?.style ?? "sphere";
      if (sz <= 0.0001 || itemStyle !== style) {
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const x = slab[b], y = slab[b + 1], z = slab[b + 2];
      const vx = slab[b + 3], vy = slab[b + 4], age = slab[b + 7];
      const lifeFrac = Math.max(0, Math.min(1, age / Math.max(meta?.lifeS ?? 1.5, 0.05)));
      dummy.position.set(x, y, z);

      if (style === "droplet") {
        const spd = Math.hypot(vx, vy);
        const fade = lifeFrac > 0.85 ? Math.max(0.05, (1 - lifeFrac) / 0.15) : 1;
        if (spd > 0.15) {
          velDir.set(vx / spd, vy / spd, 0).normalize();
          dummy.quaternion.setFromUnitVectors(upVec, velDir);
        } else {
          dummy.quaternion.identity();
        }
        const stretch = 1.15 + Math.min(1.65, spd * 0.25);
        dummy.scale.set(sz * 0.68 * fade, sz * stretch * fade, sz * 0.68 * fade);
      } else if (style === "wisp") {
        const fadeIn = Math.min(1, lifeFrac / 0.14);
        const fadeOut = Math.max(0.05, 1 - Math.pow(lifeFrac, 1.35));
        const puff = (0.75 + 0.9 * lifeFrac) * fadeIn * fadeOut;
        dummy.quaternion.copy(camera.quaternion);
        const spd = Math.hypot(vx, vy);
        const sx = sz * 2.5 * puff * (1 + Math.min(0.9, spd * 0.14));
        const sy = sz * 2.1 * puff;
        dummy.scale.set(sx, sy, 1);
      } else if (style === "bubble") {
        dummy.quaternion.copy(camera.quaternion);
        const fadeOut = lifeFrac > 0.88 ? Math.max(0.1, (1 - lifeFrac) / 0.12) : 1;
        dummy.scale.set(sz * 1.45 * fadeOut, sz * 1.45 * fadeOut, 1);
      } else {
        dummy.quaternion.identity();
        dummy.scale.set(sz, sz, sz);
      }

      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, meta?.color ?? defaultColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  if (capacity <= 0) return null;

  if (style === "wisp") {
    return (
      <instancedMesh key={`wisp_${capacity}_${hasGlow ? 1 : 0}`} ref={meshRef} args={[undefined, undefined, capacity]} frustumCulled={false} renderOrder={5}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={wispTex} transparent opacity={hasGlow ? 0.62 : 0.48} depthWrite={false} side={THREE.DoubleSide} blending={hasGlow ? THREE.AdditiveBlending : THREE.NormalBlending} />
      </instancedMesh>
    );
  }
  if (style === "bubble") {
    return (
      <instancedMesh key={`bubble_${capacity}`} ref={meshRef} args={[undefined, undefined, capacity]} frustumCulled={false} renderOrder={5}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={bubbleTex} transparent opacity={0.78} depthWrite={false} side={THREE.DoubleSide} />
      </instancedMesh>
    );
  }
  return (
    <instancedMesh key={`${style}_${capacity}`} ref={meshRef} args={[undefined, undefined, capacity]} frustumCulled={false} renderOrder={5}>
      <sphereGeometry args={[1, 8, 8]} />
      <meshBasicMaterial transparent opacity={style === "droplet" ? 0.92 : 0.85} depthWrite={style !== "droplet"} />
    </instancedMesh>
  );
}

export function ParticleLayer({ capacity, slabRef, emitters }: Props) {
  const { phaseInfo, activeStyles, wispGlow } = useMemo(() => {
    const map = new Map<number, { color: THREE.Color; style: ParticleVisualStyle; lifeS: number; glow: number }>();
    const styles = new Set<ParticleVisualStyle>();
    let glow = false;
    for (const em of emitters) {
      const style: ParticleVisualStyle = em.style ?? "sphere";
      styles.add(style);
      if (style === "wisp" && (em.glow ?? 0) > 0.25) glow = true;
      map.set(em.phase_id, { color: new THREE.Color(em.color), style, lifeS: em.life_s, glow: em.glow ?? 0 });
    }
    if (styles.size === 0) styles.add("sphere");
    return { phaseInfo: map, activeStyles: Array.from(styles), wispGlow: glow };
  }, [emitters]);

  if (capacity <= 0) return null;

  return (
    <>
      {activeStyles.map((st) => (
        <StyleParticleBucket key={st} style={st} capacity={capacity} slabRef={slabRef} phaseInfo={phaseInfo} hasGlow={wispGlow} />
      ))}
    </>
  );
}
