import { evalMathExpr, evalTable1D } from "../contracts/exprEval";
import { SimNetworkRuntime } from "./simNetwork";
import {
  NODE_SLAB_STRIDE,
  packNodeSlabFlags,
  PARTICLE_STRIDE,
  type EaseKind,
  type EngineFrame,
  type KeyframeSpec,
  type NodeTransformOverride,
  type SceneIr,
  type TrackSpec,
  type Vec3,
} from "../contracts/ir";

function applyEase(kind: EaseKind, tRaw: number): number {
  const t = Math.max(0, Math.min(1, tRaw));
  switch (kind) {
    case "linear": return t;
    case "step": return t >= 1 ? 1 : 0;
    case "smoothstep": return t * t * (3 - 2 * t);
    case "ease_in_cubic": return t * t * t;
    case "ease_out_cubic": return 1 - Math.pow(1 - t, 3);
    case "ease_in_out_cubic":
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "spring_damped":
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return 1 - Math.exp(-6 * t) * Math.cos(10 * t);
  }
}

function evalScalar(track: TrackSpec, t: number): number | null {
  const kfs: KeyframeSpec[] = track.keyframes;
  if (!kfs.length) return null;
  if (t <= kfs[0].t || kfs.length === 1) return typeof kfs[0].v === "number" ? kfs[0].v : null;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return typeof last.v === "number" ? last.v : null;
  let lo = 0;
  let hi = kfs.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo].v;
  const b = kfs[hi].v;
  if (typeof a !== "number" || typeof b !== "number") return null;
  const u = applyEase(kfs[hi].ease, (t - kfs[lo].t) / Math.max(kfs[hi].t - kfs[lo].t, 1e-9));
  return a + (b - a) * u;
}

function evalVec3(track: TrackSpec, t: number): Vec3 | null {
  const kfs = track.keyframes;
  if (!kfs.length) return null;
  if (t <= kfs[0].t || kfs.length === 1) return Array.isArray(kfs[0].v) ? [...kfs[0].v] as Vec3 : null;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return Array.isArray(last.v) ? [...last.v] as Vec3 : null;
  let lo = 0;
  let hi = kfs.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo].v;
  const b = kfs[hi].v;
  if (!Array.isArray(a) || !Array.isArray(b)) return null;
  const u = applyEase(kfs[hi].ease, (t - kfs[lo].t) / Math.max(kfs[hi].t - kfs[lo].t, 1e-9));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, u: number): number { const u2 = u * u, u3 = u2 * u; return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3); }
function evalVec3CatmullRom(track: TrackSpec, t: number): Vec3 | null {
  const kfs = track.keyframes; if (kfs.length < 3) return evalVec3(track, t);
  if (t <= kfs[0].t) return Array.isArray(kfs[0].v) ? [...kfs[0].v] as Vec3 : null;
  const last = kfs.length - 1; if (t >= kfs[last].t) return Array.isArray(kfs[last].v) ? [...kfs[last].v] as Vec3 : null;
  let lo = 0, hi = last; while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (kfs[m].t <= t) lo = m; else hi = m; }
  const p0 = kfs[Math.max(0, lo - 1)].v, p1 = kfs[lo].v, p2 = kfs[hi].v, p3 = kfs[Math.min(last, hi + 1)].v;
  if (!Array.isArray(p0) || !Array.isArray(p1) || !Array.isArray(p2) || !Array.isArray(p3)) return null;
  const u = applyEase(kfs[hi].ease, (t - kfs[lo].t) / Math.max(kfs[hi].t - kfs[lo].t, 1e-9));
  return [catmullRom1D(p0[0], p1[0], p2[0], p3[0], u), catmullRom1D(p0[1], p1[1], p2[1], p3[1], u), catmullRom1D(p0[2], p1[2], p2[2], p3[2], u)];
}
class SeededRng {
  private s: bigint;
  constructor(seed: number) {
    this.s = seed === 0 ? 0x9e3779b97f4a7c15n : BigInt(Math.abs(Math.floor(seed)));
  }
  next(): number {
    let x = this.s & 0xffffffffffffffffn;
    x ^= (x >> 12n) & 0xffffffffffffffffn;
    x ^= (x << 25n) & 0xffffffffffffffffn;
    x ^= (x >> 27n) & 0xffffffffffffffffn;
    this.s = x;
    const out = (x * 0x2545f4914f6cdd1dn) & 0xffffffffffffffffn;
    return Number(out >> 11n) / 9007199254740992;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
}


export function solveIk2Bone2D(dx: number, dy: number, l1: number, l2: number, bendDir = 1): { th1Deg: number; th2WorldDeg: number; elbowX: number; elbowY: number; wristX: number; wristY: number } {
  const minR = Math.abs(l1 - l2) + 1e-4, maxR = Math.max(minR, l1 + l2 - 1e-4), d = Math.max(minR, Math.min(maxR, Math.hypot(dx, dy)));
  const baseAng = Math.atan2(dy, dx), cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), cosB = Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)));
  const sgn = bendDir < 0 ? -1 : 1, th1 = baseAng + sgn * Math.acos(cosA), th2World = th1 - sgn * (Math.PI - Math.acos(cosB));
  const elbowX = l1 * Math.cos(th1), elbowY = l1 * Math.sin(th1), wristX = elbowX + l2 * Math.cos(th2World), wristY = elbowY + l2 * Math.sin(th2World), r2d = 180 / Math.PI;
  return { th1Deg: th1 * r2d, th2WorldDeg: th2World * r2d, elbowX, elbowY, wristX, wristY };
}
export function solveCrankSlider2D(angleDeg: number, r: number, l: number): { pinX: number; pinY: number; sliderX: number; rodAngleDeg: number } {
  const th = (angleDeg * Math.PI) / 180, pinX = r * Math.cos(th), pinY = r * Math.sin(th), safeL = Math.max(r + 1e-4, l);
  return { pinX, pinY, sliderX: pinX + Math.sqrt(Math.max(1e-8, safeL * safeL - pinY * pinY)), rodAngleDeg: (Math.asin(Math.max(-1, Math.min(1, -pinY / safeL))) * 180) / Math.PI };
}
interface CompiledNodeSlot { sceneIdx: number; id: string; parentSlot: number | null; }
function compileTopoNodes(scene: SceneIr): { slots: CompiledNodeSlot[]; idToSlot: Map<string, number> } {
  const n = scene.nodes.length, idToScene = new Map<string, number>();
  for (let i = 0; i < n; i++) idToScene.set(scene.nodes[i].id, i);
  const visited = new Uint8Array(n), order: number[] = [];
  const dfs = (u: number) => {
    if (visited[u] !== 0) return; visited[u] = 1;
    const pid = scene.nodes[u].parent_id;
    if (pid) { const pIdx = idToScene.get(pid); if (pIdx !== undefined && visited[pIdx] === 0) dfs(pIdx); }
    visited[u] = 2; order.push(u);
  };
  for (let i = 0; i < n; i++) dfs(i);
  const idToSlot = new Map<string, number>(), slots: CompiledNodeSlot[] = [];
  for (let slotIdx = 0; slotIdx < order.length; slotIdx++) {
    const sceneIdx = order[slotIdx], nd = scene.nodes[sceneIdx];
    const parentSlot = nd.parent_id ? (idToSlot.get(nd.parent_id) ?? null) : null;
    idToSlot.set(nd.id, slotIdx); slots.push({ sceneIdx, id: nd.id, parentSlot });
  }
  return { slots, idToSlot };
}
function composeMat4XyzPivot(pos: Vec3, rotDeg: Vec3, scl: Vec3, pivot: Vec3, out: Float32Array, off: number): void {
  const d2r = Math.PI / 180;
  const sx = Math.sin(rotDeg[0] * d2r), cx = Math.cos(rotDeg[0] * d2r), sy = Math.sin(rotDeg[1] * d2r), cy = Math.cos(rotDeg[1] * d2r), sz = Math.sin(rotDeg[2] * d2r), cz = Math.cos(rotDeg[2] * d2r);
  const a00 = (cy * cz) * scl[0], a10 = (cx * sz + sx * sy * cz) * scl[0], a20 = (sx * sz - cx * sy * cz) * scl[0];
  const a01 = (-cy * sz) * scl[1], a11 = (cx * cz - sx * sy * sz) * scl[1], a21 = (sx * cz + cx * sy * sz) * scl[1];
  const a02 = sy * scl[2], a12 = (-sx * cy) * scl[2], a22 = (cx * cy) * scl[2];
  out[off + 0] = a00; out[off + 1] = a10; out[off + 2] = a20; out[off + 3] = 0;
  out[off + 4] = a01; out[off + 5] = a11; out[off + 6] = a21; out[off + 7] = 0;
  out[off + 8] = a02; out[off + 9] = a12; out[off + 10] = a22; out[off + 11] = 0;
  out[off + 12] = pos[0] + pivot[0] - (a00 * pivot[0] + a01 * pivot[1] + a02 * pivot[2]);
  out[off + 13] = pos[1] + pivot[1] - (a10 * pivot[0] + a11 * pivot[1] + a12 * pivot[2]);
  out[off + 14] = pos[2] + pivot[2] - (a20 * pivot[0] + a21 * pivot[1] + a22 * pivot[2]);
  out[off + 15] = 1;
}
function mulMat4ColMajor(a: Float32Array, aOff: number, b: Float32Array, bOff: number, out: Float32Array, outOff: number): void {
  for (let col = 0; col < 4; col++) {
    const b0 = b[bOff + col * 4], b1 = b[bOff + col * 4 + 1], b2 = b[bOff + col * 4 + 2], b3 = b[bOff + col * 4 + 3];
    for (let row = 0; row < 4; row++) out[outOff + col * 4 + row] = a[aOff + row] * b0 + a[aOff + 4 + row] * b1 + a[aOff + 8 + row] * b2 + a[aOff + 12 + row] * b3;
  }
}
export class TsFallbackEngine {
  private scene: SceneIr;
  private simTime = 0;
  private stepIdx = 0;
  private accum = 0;
  private params: Record<string, number> = {};
  private limits = new Map<string, [number, number]>();
  private overrides = new Map<string, number>();
  private ruleStates: { state: 0 | 1 | 2 | 3; out: number; pidInt: number; pidPrevErr: number; pidInit: boolean }[] = [];
  private camPos: Vec3;
  private camTgt: Vec3;
  private camFov: number;
  private nodeTransforms: Record<string, NodeTransformOverride> = {};
  private explodeFactor = 0;
  private explodeOverride: number | null = null;
  private network: SimNetworkRuntime;
  private cutawayOffset?: number;
  private cutawayBoxMin?: Vec3;
  private cutawayBoxMax?: Vec3;
  private sunAzimuthDeg?: number;
  private sunElevationDeg?: number;
  private slab: Float32Array;
  private vz: Float64Array;
  private life: Float64Array;
  private gx: Float64Array;
  private gy: Float64Array;
  private gz: Float64Array;
  private drag: Float64Array;
  private alive: Uint8Array;
  private emitAccum: number[];
  private cursor = 0;
  private activeCount = 0;
  private rng: SeededRng;
  private compiledNodes: CompiledNodeSlot[];
  private idToSlot: Map<string, number>;
  private worldMats: Float32Array;
  private localMatScratch = new Float32Array(16);
  private nodeSlab: Float32Array;

  constructor(scene: SceneIr) {
    this.scene = scene;
    const cap = scene.solver.particle_capacity;
    this.slab = new Float32Array(cap * PARTICLE_STRIDE);
    this.vz = new Float64Array(cap);
    this.life = new Float64Array(cap);
    this.gx = new Float64Array(cap);
    this.gy = new Float64Array(cap);
    this.gz = new Float64Array(cap);
    this.drag = new Float64Array(cap);
    this.alive = new Uint8Array(cap);
    this.emitAccum = scene.emitters.map(() => 0);
    this.rng = new SeededRng(scene.solver.rng_seed);
    this.camPos = [...scene.camera.position];
    this.camTgt = [...scene.camera.target];
    this.camFov = scene.camera.fov_deg;
    this.network = new SimNetworkRuntime(scene.sim_network);
    const topo = compileTopoNodes(scene);
    this.compiledNodes = topo.slots; this.idToSlot = topo.idToSlot;
    this.worldMats = new Float32Array(this.compiledNodes.length * 16);
    this.nodeSlab = new Float32Array(this.compiledNodes.length * NODE_SLAB_STRIDE);
    this.reset();
  }

  reset(): void {
    this.simTime = 0;
    this.stepIdx = 0;
    this.accum = 0;
    this.overrides.clear();
    this.nodeTransforms = {};
    this.explodeFactor = 0;
    this.cutawayOffset = undefined; this.cutawayBoxMin = undefined; this.cutawayBoxMax = undefined; this.sunAzimuthDeg = undefined; this.sunElevationDeg = undefined;
    this.explodeOverride = null;
    this.params = {};
    this.limits.clear();
    for (const p of this.scene.params) {
      this.params[p.id] = p.value;
      this.limits.set(p.id, [p.min, p.max]);
    }
    this.ruleStates = this.scene.rules.map(() => ({ state: 0, out: 0, pidInt: 0, pidPrevErr: 0, pidInit: false }));
    this.slab.fill(0);
    this.alive.fill(0);
    this.emitAccum.fill(0);
    this.cursor = 0;
    this.activeCount = 0;
    this.rng = new SeededRng(this.scene.solver.rng_seed);
    this.camPos = [...this.scene.camera.position];
    this.camTgt = [...this.scene.camera.target];
    this.camFov = this.scene.camera.fov_deg;
    this.network.reset();
    this.network.writeBackParams(this.params, this.limits);
    this.applyTimeline();
    this.rebuildNodeSlab();
  }

  setParamOverride(id: string, value: number): void {
    if (!Number.isFinite(value) || !this.limits.has(id)) return;
    const [lo, hi] = this.limits.get(id)!;
    const clamped = Math.max(lo, Math.min(hi, value));
    this.overrides.set(id, clamped);
    this.params[id] = clamped;
  }

  clearParamOverride(id: string): void {
    this.overrides.delete(id);
  }
  setExplodeOverride(val: number | null): void {
    this.explodeOverride = val !== null && Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : null;
    this.rebuildNodeSlab();
  }

  seek(timeS: number): void {
    const d = this.scene.solver.duration_s;
    this.simTime = this.scene.solver.loop ? ((timeS % d) + d) % d : Math.max(0, Math.min(d, timeS));
    this.applyTimeline();
    for (const [k, v] of this.overrides.entries()) this.params[k] = v;
    this.rebuildNodeSlab();
  }

  step(dtFrame: number): EngineFrame {
    if (!Number.isFinite(dtFrame) || dtFrame < 0) {
      return { ...this.snapshot(), status: "HALTED_INVALID" };
    }
    const fixed = this.scene.solver.fixed_dt_s;
    this.accum += Math.min(dtFrame, fixed * this.scene.solver.max_substeps);
    let n = 0;
    while (this.accum >= fixed && n < this.scene.solver.max_substeps) {
      this.accum -= fixed;
      this.stepFixed(fixed);
      n++;
    }
    if (n === 0) { for (const [k, v] of this.overrides.entries()) this.params[k] = v; this.rebuildNodeSlab(); }
    return this.snapshot();
  }

  copyParticleSlab(): Float32Array { return new Float32Array(this.slab); }
  copyNodeSlab(): Float32Array { return new Float32Array(this.nodeSlab); }
  getNodeSlotIds(): string[] { return this.compiledNodes.map((s) => s.id); }
  private rebuildNodeSlab(): void {
    const n = this.compiledNodes.length; if (n === 0) return;
    const effExplode = this.explodeOverride ?? this.explodeFactor;
    const lPos: Vec3[] = new Array(n), lRot: Vec3[] = new Array(n), lScl: Vec3[] = new Array(n);
    const vis = new Uint8Array(n), opa = new Float32Array(n), rev = new Float32Array(n), emi = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const slot = this.compiledNodes[i], nd = this.scene.nodes[slot.sceneIdx], ov = this.nodeTransforms[slot.id];
      const pos: Vec3 = [...(ov?.position ?? nd.position)], rot: Vec3 = [...(ov?.rotation_deg ?? nd.rotation_deg)], scl: Vec3 = [...(ov?.scale ?? nd.scale)];
      if (nd.explode_vector) { pos[0] += nd.explode_vector[0] * effExplode; pos[1] += nd.explode_vector[1] * effExplode; pos[2] += nd.explode_vector[2] * effExplode; }
      let v = nd.visible, o = 1.0, r = Math.max(0, Math.min(1, nd.reveal?.progress ?? 1.0)), e = 0.0;
      const b = nd.bindings;
      if (b) {
        if (b.visible_when_param) v = v && (this.params[b.visible_when_param] ?? 0) >= (b.visible_threshold ?? 0.5);
        if (b.phase_start_s !== undefined && this.simTime < b.phase_start_s) v = false;
        if (b.phase_end_s !== undefined && this.simTime > b.phase_end_s) v = false;
        if (b.spin_param) { const d = this.simTime * (this.params[b.spin_param] ?? 0) * (b.spin_deg_per_s ?? -240); if (b.spin_axis === "x") rot[0] += d; else if (b.spin_axis === "y") rot[1] += d; else rot[2] += d; }
        if (b.rotate_param) { const d = (this.params[b.rotate_param] ?? 0) * (b.rotate_scale_deg ?? 1); if (b.rotate_axis === "x") rot[0] += d; else if (b.rotate_axis === "z") rot[2] += d; else rot[1] += d; }
        if (b.translate_param) { const d = (this.params[b.translate_param] ?? 0) * (b.translate_scale ?? 1); if (b.translate_axis === "y") pos[1] += d; else if (b.translate_axis === "z") pos[2] += d; else pos[0] += d; }
        if (b.compress_param) scl[1] *= 1 - 0.5 * Math.max(0, Math.min(1, this.params[b.compress_param] ?? 0));
        if (b.opacity_param) o = Math.max(0, Math.min(1, this.params[b.opacity_param] ?? 1));
        if (b.reveal_param) r = Math.max(0, Math.min(1, this.params[b.reveal_param] ?? 1));
        if (b.emissive_param) e = Math.max(0, Math.min(1, this.params[b.emissive_param] ?? 0));
      }
      lPos[i] = pos; lRot[i] = rot; lScl[i] = scl; vis[i] = v ? 1 : 0; opa[i] = o; rev[i] = r; emi[i] = e;
    }
    for (const j of this.scene.joints ?? []) {
      if (j.kind === "revolute") { const si = this.idToSlot.get(j.target_node_id); if (si !== undefined) { const a = (this.params[j.angle_param] ?? 0) * (j.multiplier ?? 1) + (j.offset_deg ?? 0); lRot[si][0] += j.axis[0]*a; lRot[si][1] += j.axis[1]*a; lRot[si][2] += j.axis[2]*a; } }
      else if (j.kind === "prismatic") { const si = this.idToSlot.get(j.target_node_id); if (si !== undefined) { const t = (this.params[j.travel_param] ?? 0) * (j.multiplier ?? 1) + (j.offset ?? 0); lPos[si][0] += j.axis[0]*t; lPos[si][1] += j.axis[1]*t; lPos[si][2] += j.axis[2]*t; } }
      else if (j.kind === "gear_couple") { const sd = this.idToSlot.get(j.driver_node_id), sv = this.idToSlot.get(j.driven_node_id); if (sd !== undefined && sv !== undefined) { const d = (lRot[sd][0]*j.axis[0] + lRot[sd][1]*j.axis[1] + lRot[sd][2]*j.axis[2]) * j.ratio; lRot[sv][0] += j.axis[0]*d; lRot[sv][1] += j.axis[1]*d; lRot[sv][2] += j.axis[2]*d; } }
      else if (j.kind === "explode_group") {
        const fac = Math.max(0, Math.min(1, j.factor_param ? (this.params[j.factor_param] ?? effExplode) : effExplode));
        if (Math.abs(fac) > 1e-6 && j.target_tags.length) {
          const sp = j.step_spacing ?? 1.5, dir = j.direction ?? [0, 1, 0];
          for (let i = 0; i < n; i++) {
            const nd = this.scene.nodes[this.compiledNodes[i].sceneIdx];
            const rank = j.target_tags.findIndex((t) => nd.tags?.includes(t)); if (rank < 0) continue;
            if (j.mode === "vertical_floor_lift") lPos[i][1] += (rank + 1) * sp * fac;
            else if (j.mode === "radial") { const l = Math.max(1e-4, Math.hypot(lPos[i][0], lPos[i][2])); lPos[i][0] += (lPos[i][0]/l)*sp*fac; lPos[i][2] += (lPos[i][2]/l)*sp*fac; }
            else { const m = (rank + 1) * sp * fac; lPos[i][0] += dir[0]*m; lPos[i][1] += dir[1]*m; lPos[i][2] += dir[2]*m; }
          }
        }
      } else if (j.kind === "crank_slider") {
        const ang = (this.params[j.angle_param] ?? 0) * (j.multiplier ?? 1) + (j.offset_deg ?? 0), sc = j.crank_node_id ? this.idToSlot.get(j.crank_node_id) : undefined;
        const org: Vec3 = j.origin ?? (sc !== undefined ? lPos[sc] : [0, 0, 0]), { pinX, pinY, sliderX, rodAngleDeg } = solveCrankSlider2D(ang, j.crank_radius, j.rod_length);
        if (sc !== undefined) lRot[sc][2] = ang;
        const sr = j.rod_node_id ? this.idToSlot.get(j.rod_node_id) : undefined; if (sr !== undefined) { lPos[sr] = [org[0] + (pinX + sliderX)*0.5, org[1] + pinY*0.5, org[2]]; lRot[sr][2] = rodAngleDeg; }
        const ss = j.slider_node_id ? this.idToSlot.get(j.slider_node_id) : undefined; if (ss !== undefined) lPos[ss] = [org[0] + sliderX, org[1], org[2]];
      } else if (j.kind === "ik_2bone") {
        const su = this.idToSlot.get(j.upper_node_id), sl = this.idToSlot.get(j.lower_node_id);
        if (su !== undefined && sl !== undefined) {
          const org: Vec3 = j.origin ?? lPos[su], bt: Vec3 = j.target_pos ?? [org[0] + j.upper_length, org[1] + j.lower_length * 0.5, org[2]];
          const tx = j.target_x_param ? (this.params[j.target_x_param] ?? bt[0]) : bt[0], ty = j.target_y_param ? (this.params[j.target_y_param] ?? bt[1]) : bt[1];
          const isZy = j.plane === "zy", sol = solveIk2Bone2D(isZy ? tx - org[2] : tx - org[0], ty - org[1], j.upper_length, j.lower_length, j.bend_direction ?? 1);
          const lp = this.compiledNodes[sl].parentSlot === su, se = j.effector_node_id ? this.idToSlot.get(j.effector_node_id) : undefined;
          if (isZy) { lPos[su] = [...org]; lRot[su][0] = -sol.th1Deg; if (lp) { lPos[sl] = [0, 0, j.upper_length]; lRot[sl][0] = -(sol.th2WorldDeg - sol.th1Deg); } else { lPos[sl] = [org[0], org[1] + sol.elbowY, org[2] + sol.elbowX]; lRot[sl][0] = -sol.th2WorldDeg; } if (se !== undefined) lPos[se] = [org[0], org[1] + sol.wristY, org[2] + sol.wristX]; }
          else { lPos[su] = [...org]; lRot[su][2] = sol.th1Deg; if (lp) { lPos[sl] = [j.upper_length, 0, 0]; lRot[sl][2] = sol.th2WorldDeg - sol.th1Deg; } else { lPos[sl] = [org[0] + sol.elbowX, org[1] + sol.elbowY, org[2]]; lRot[sl][2] = sol.th2WorldDeg; } if (se !== undefined) lPos[se] = [org[0] + sol.wristX, org[1] + sol.wristY, org[2]]; }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const slot = this.compiledNodes[i], nd = this.scene.nodes[slot.sceneIdx], pivot: Vec3 = nd.pivot ?? [0, 0, 0], wOff = i * 16;
      if (slot.parentSlot === null) composeMat4XyzPivot(lPos[i], lRot[i], lScl[i], pivot, this.worldMats, wOff);
      else { composeMat4XyzPivot(lPos[i], lRot[i], lScl[i], pivot, this.localMatScratch, 0); mulMat4ColMajor(this.worldMats, slot.parentSlot * 16, this.localMatScratch, 0, this.worldMats, wOff); }
      const base = i * NODE_SLAB_STRIDE;
      for (let k = 0; k < 16; k++) this.nodeSlab[base + k] = this.worldMats[wOff + k];
      this.nodeSlab[base + 16] = opa[i]; this.nodeSlab[base + 17] = rev[i]; this.nodeSlab[base + 18] = emi[i]; this.nodeSlab[base + 19] = packNodeSlabFlags(vis[i] === 1, nd.reveal?.axis);
    }
  }

  private stepFixed(dt: number): void {
    const d = this.scene.solver.duration_s;
    this.simTime += dt;
    if (this.scene.solver.loop && this.simTime >= d) this.simTime -= d;
    if (!this.scene.solver.loop && this.simTime > d) this.simTime = d;

    this.applyTimeline();
    for (const [k, v] of this.overrides.entries()) this.params[k] = v;
    this.network.step(this.params, this.limits, dt);
    for (const [id, value] of this.overrides) this.params[id] = value;

    this.scene.rules.forEach((r, i) => {
      // Manual mode freezes the controller, including its integral term.
      if (this.overrides.has(r.output_param)) return;
      const rt = this.ruleStates[i];
      if (r.kind === "threshold_hysteresis") {
        const x = r.input_param ? (this.params[r.input_param] ?? 0) : 0;
        const hi = r.set_high ?? 1;
        const lo = r.reset_low ?? 0;
        const ot = Math.max(r.open_time_s ?? 0.2, 1e-4);
        const ct = Math.max(r.close_time_s ?? 0.4, 1e-4);
        if (rt.state === 0 && x >= hi) rt.state = 1;
        else if (rt.state === 1) {
          rt.out = Math.min(1, rt.out + dt / ot);
          if (rt.out >= 1) rt.state = 2;
        } else if (rt.state === 2) {
          rt.out = 1;
          if (x <= lo) rt.state = 3;
        } else if (rt.state === 3) {
          rt.out = Math.max(0, rt.out - dt / ct);
          if (rt.out <= 0) rt.state = 0;
        }
        this.params[r.output_param] = rt.out;
        if (r.state_param) this.params[r.state_param] = rt.state;
      } else if (r.kind === "linear_map") {
        const x = r.input_param ? (this.params[r.input_param] ?? 0) : 0;
        const imin = r.in_min ?? 0;
        const imax = r.in_max ?? 1;
        const span = imax - imin;
        const u = Math.abs(span) < 1e-9 ? 0 : Math.max(0, Math.min(1, (x - imin) / span));
        this.params[r.output_param] = (r.out_min ?? 0) + ((r.out_max ?? 1) - (r.out_min ?? 0)) * u;
      } else if (r.kind === "clamp") {
        const x = r.input_param ? (this.params[r.input_param] ?? 0) : 0;
        this.params[r.output_param] = Math.max(r.out_min ?? 0, Math.min(r.out_max ?? 1, x));
      } else if (r.kind === "sine_wave") {
        this.params[r.output_param] = (r.bias ?? 0) + (r.amplitude ?? 1) * Math.sin(2 * Math.PI * (r.frequency_hz ?? 0.5) * this.simTime);
      } else if (r.kind === "integrator_balance") {
        const inlet = r.inlet_param ? (this.params[r.inlet_param] ?? 0) : 0;
        const outlet = r.outlet_param ? (this.params[r.outlet_param] ?? 0) : 0;
        const relief = r.relief_param ? (this.params[r.relief_param] ?? 0) : 0;
        const cur = this.params[r.output_param] ?? 0;
        const [lo, hi] = this.limits.get(r.output_param) ?? [-1e9, 1e9];
        this.params[r.output_param] = Math.max(lo, Math.min(hi, cur + (r.gain ?? 1) * (inlet - outlet - relief) * dt));
      } else if (r.kind === "pid") {
        const pv = this.params[r.input_param ?? ""] ?? 0;
        const sp = r.setpoint_param ? (this.params[r.setpoint_param] ?? (r.setpoint ?? 0.5)) : (r.setpoint ?? 0.5);
        const err = r.reverse_acting ? (pv - sp) : (sp - pv);
        const kp = r.kp ?? 1, ki = r.ki ?? 0.2, kd = r.kd ?? 0, bias = r.bias ?? 0.5;
        const [pLo, pHi] = this.limits.get(r.output_param) ?? [0, 1];
        const oMin = r.out_min ?? pLo, oMax = r.out_max ?? pHi;
        const deriv = rt.pidInit && dt > 1e-6 ? (err - rt.pidPrevErr) / dt : 0;
        const nextInt = rt.pidInt + err * dt;
        const uRaw = bias + kp * err + ki * nextInt + kd * deriv;
        const uClamped = Math.max(oMin, Math.min(oMax, uRaw));
        if ((uRaw >= oMin && uRaw <= oMax) || (uRaw > oMax && err < 0) || (uRaw < oMin && err > 0)) rt.pidInt = nextInt;
        rt.pidPrevErr = err; rt.pidInit = true; rt.out = uClamped;
        this.params[r.output_param] = uClamped;
      } else if (r.kind === "expr" && r.expression) {
        const effSunAz = this.sunAzimuthDeg ?? this.scene.lighting?.sun_azimuth_deg ?? 45;
        const effSunEl = this.sunElevationDeg ?? this.scene.lighting?.sun_elevation_deg ?? 52;
        const sunFactor = Math.max(0, Math.min(1, Math.sin((effSunEl * Math.PI) / 180)));
        try { const v = evalMathExpr(r.expression, { ...this.params, sim_time_s: this.simTime, dt, sun_factor: sunFactor, sun_elevation_deg: effSunEl, sun_azimuth_deg: effSunAz }); const [lo, hi] = this.limits.get(r.output_param) ?? [-1e9, 1e9]; this.params[r.output_param] = Math.max(lo, Math.min(hi, v)); } catch { /* noop */ }
      } else if (r.kind === "table_1d" && Array.isArray(r.points) && r.points.length >= 2) {
        const v = evalTable1D(r.points, r.input_param ? (this.params[r.input_param] ?? 0) : 0); const [lo, hi] = this.limits.get(r.output_param) ?? [-1e9, 1e9]; this.params[r.output_param] = Math.max(lo, Math.min(hi, v));
      }
    });

    this.stepParticles(dt);
    this.stepIdx++;
    this.rebuildNodeSlab();
  }

  private applyTimeline(): void {
    this.nodeTransforms = {};
    this.explodeFactor = 0;
    const useSpline = this.scene.camera.path_mode === "catmull_rom_spline";
    for (const tr of this.scene.timeline.tracks) {
      if (tr.target === "camera.position") {
        const v = useSpline ? evalVec3CatmullRom(tr, this.simTime) : evalVec3(tr, this.simTime);
        if (v) this.camPos = v;
      } else if (tr.target === "camera.target") {
        const v = useSpline ? evalVec3CatmullRom(tr, this.simTime) : evalVec3(tr, this.simTime);
        if (v) this.camTgt = v;
      } else if (tr.target === "assembly.explode") {
        const v = evalScalar(tr, this.simTime);
        if (v !== null) this.explodeFactor = Math.max(0, Math.min(1, v));
      } else if (tr.target === "cutaway.offset") { const v = evalScalar(tr, this.simTime); if (v !== null) this.cutawayOffset = v;
      } else if (tr.target === "cutaway.box_min") { const v = evalVec3(tr, this.simTime); if (v) this.cutawayBoxMin = v;
      } else if (tr.target === "cutaway.box_max") { const v = evalVec3(tr, this.simTime); if (v) this.cutawayBoxMax = v;
      } else if (tr.target === "lighting.sun_azimuth_deg") { const v = evalScalar(tr, this.simTime); if (v !== null) this.sunAzimuthDeg = v;
      } else if (tr.target === "lighting.sun_elevation_deg") { const v = evalScalar(tr, this.simTime); if (v !== null) this.sunElevationDeg = Math.max(2, Math.min(89, v));
      } else if (tr.target === "camera.fov_deg") {
        const v = evalScalar(tr, this.simTime);
        if (v !== null) this.camFov = Math.max(5, Math.min(120, v));
      } else if (tr.target.startsWith("param.")) {
        const pid = tr.target.slice(6);
        if (!this.overrides.has(pid)) {
          const v = evalScalar(tr, this.simTime);
          if (v !== null) {
            const [lo, hi] = this.limits.get(pid) ?? [-1e9, 1e9];
            this.params[pid] = Math.max(lo, Math.min(hi, v));
          }
        }
      } else if (tr.target.startsWith("node.")) {
        const parts = tr.target.slice(5).split(".");
        if (parts.length === 2) {
          const [nid, field] = parts;
          const v = evalVec3(tr, this.simTime);
          if (v) {
            const entry = (this.nodeTransforms[nid] ??= {});
            if (field === "position") entry.position = v;
            else if (field === "rotation_deg") entry.rotation_deg = v;
            else if (field === "scale") entry.scale = v;
          }
        }
      }
    }
  }

  private stepParticles(dt: number): void {
    const cap = this.scene.solver.particle_capacity;
    if (cap === 0) return;

    let budget = cap;
    this.scene.emitters.forEach((em, ei) => {
      const rs = em.rate_param ? Math.max(0, this.params[em.rate_param] ?? 0) : 1;
      const ss = em.speed_param ? Math.max(0, this.params[em.speed_param] ?? 0) : 1;
      this.emitAccum[ei] += em.rate_per_s * rs * dt;
      const requested = Math.max(0, this.emitAccum[ei]) || 0;
      const count = Math.min(budget, Math.floor(requested));
      budget -= count;
      this.emitAccum[ei] = Number.isFinite(requested) ? requested % 1 : 0;
      for (let k = 0; k < count; k++) {
        const idx = this.cursor % cap;
        this.cursor = (this.cursor + 1) % cap;
        const jit = em.jitter ?? [0, 0, 0];
        const b = idx * PARTICLE_STRIDE;
        // Match ParticleSystem::spawn_one: jitter, spread, then speed.
        this.slab[b] = em.origin[0] + this.rng.range(-jit[0], jit[0]);
        this.slab[b + 1] = em.origin[1] + this.rng.range(-jit[1], jit[1]);
        this.slab[b + 2] = em.origin[2] + this.rng.range(-jit[2], jit[2]);
        const dlen = Math.max(1e-9, Math.sqrt(em.direction[0] ** 2 + em.direction[1] ** 2 + em.direction[2] ** 2));
        const sr = (em.spread_deg * (Math.PI / 180)) * 0.5;
        let dx = em.direction[0] / dlen + this.rng.range(-sr, sr);
        let dy = em.direction[1] / dlen + this.rng.range(-sr, sr);
        let dz = em.direction[2] / dlen + this.rng.range(-sr, sr);
        const dn = Math.max(1e-9, Math.sqrt(dx * dx + dy * dy + dz * dz));
        dx /= dn; dy /= dn; dz /= dn;
        const spd = this.rng.range(em.speed_min, Math.max(em.speed_min, em.speed_max)) * ss;

        this.slab[b + 3] = dx * spd;
        this.slab[b + 4] = dy * spd;
        this.slab[b + 5] = em.phase_id;
        this.slab[b + 6] = em.size;
        this.slab[b + 7] = 0;

        this.vz[idx] = dz * spd;
        this.life[idx] = em.life_s;
        this.gx[idx] = em.gravity[0];
        this.gy[idx] = em.gravity[1];
        this.gz[idx] = em.gravity[2];
        this.drag[idx] = em.drag;
        this.alive[idx] = 1;
      }
    });

    let active = 0;
    for (let i = 0; i < cap; i++) {
      if (!this.alive[i]) continue;
      const b = i * PARTICLE_STRIDE;
      const age = this.slab[b + 7] + dt;
      if (age >= this.life[i]) {
        this.alive[i] = 0;
        this.slab[b + 6] = 0;
        continue;
      }
      const df = Math.max(0, 1 - this.drag[i] * dt);
      let vx = (this.slab[b + 3] + this.gx[i] * dt) * df;
      let vy = (this.slab[b + 4] + this.gy[i] * dt) * df;
      let vz = (this.vz[i] + this.gz[i] * dt) * df;
      let x = this.slab[b] + vx * dt;
      let y = this.slab[b + 1] + vy * dt;
      let z = this.slab[b + 2] + vz * dt;
      let killed = false;

      for (const col of this.scene.colliders) {
        if (col.kind === "box_bounce") {
          const dx = x - col.center[0];
          const dy = y - col.center[1];
          const dz = z - col.center[2];
          if (Math.abs(dx) <= col.half_extents[0] && Math.abs(dy) <= col.half_extents[1] && Math.abs(dz) <= col.half_extents[2]) {
            const px = col.half_extents[0] - Math.abs(dx);
            const py = col.half_extents[1] - Math.abs(dy);
            const pz = col.half_extents[2] - Math.abs(dz);
            if (px <= py && px <= pz) {
              x = col.center[0] + Math.sign(dx || 1) * col.half_extents[0];
              vx = -vx * col.restitution;
            } else if (py <= pz) {
              y = col.center[1] + Math.sign(dy || 1) * col.half_extents[1];
              vy = -vy * col.restitution;
            } else {
              z = col.center[2] + Math.sign(dz || 1) * col.half_extents[2];
              vz = -vz * col.restitution;
            }
          }
        } else if (col.kind === "floor_plane") {
          const yf = col.y_floor ?? col.center[1];
          if (y < yf) {
            y = yf;
            vy = -vy * col.restitution;
          }
        } else if (col.kind === "baffle_deflect") {
          const dx = x - col.center[0], dy = y - col.center[1], dz = z - col.center[2];
          if (Math.abs(dx) <= col.half_extents[0] && Math.abs(dy) <= col.half_extents[1] && Math.abs(dz) <= col.half_extents[2]) {
            const px = col.half_extents[0] - Math.abs(dx), py = col.half_extents[1] - Math.abs(dy), pz = col.half_extents[2] - Math.abs(dz);
            const spd = Math.max(0.2, Math.hypot(vx, vy, vz));
            if (px <= py && px <= pz) {
              const sgn = dx >= 0 ? 1 : -1;
              x = col.center[0] + sgn * col.half_extents[0];
              vx = -vx * col.restitution * 0.25;
              vy += (dy >= 0 ? 1 : -1) * spd * (0.45 + col.restitution * 0.5);
              vz += (dz >= 0 ? 1 : -1) * spd * 0.2 * col.restitution;
            } else if (py <= pz) {
              const sgn = dy >= 0 ? 1 : -1;
              y = col.center[1] + sgn * col.half_extents[1];
              vy = -vy * col.restitution * 0.35;
              vx += 0.35 * spd;
            } else {
              const sgn = dz >= 0 ? 1 : -1;
              z = col.center[2] + sgn * col.half_extents[2];
              vz = -vz * col.restitution * 0.35;
            }
          }
        } else if (col.kind === "cylinder_contain") {
          const hx = Math.max(col.half_extents[0], 1e-4);
          if (x < col.center[0] - hx) {
            x = col.center[0] - hx;
            if (vx < 0) vx = -vx * col.restitution;
          } else if (x > col.center[0] + hx) {
            x = col.center[0] + hx;
            if (vx > 0) vx = -vx * col.restitution;
          }
          const dy = y - col.center[1], dz = z - col.center[2], rMax = Math.max(col.half_extents[1], 1e-4), r = Math.hypot(dy, dz);
          if (r > rMax) {
            const ny = dy / r, nz = dz / r;
            y = col.center[1] + ny * rMax; z = col.center[2] + nz * rMax;
            const vDot = vy * ny + vz * nz;
            if (vDot > 0) {
              const s = 1 + col.restitution;
              vy -= s * vDot * ny; vz -= s * vDot * nz;
            }
          }
        } else if (col.kind === "kill_outside") {
          if (
            Math.abs(x - col.center[0]) > col.half_extents[0] ||
            Math.abs(y - col.center[1]) > col.half_extents[1] ||
            Math.abs(z - col.center[2]) > col.half_extents[2]
          ) {
            killed = true;
            break;
          }
        }
      }
      if (killed) {
        this.alive[i] = 0;
        this.slab[b + 6] = 0;
        continue;
      }
      this.slab[b] = x; this.slab[b + 1] = y; this.slab[b + 2] = z;
      this.slab[b + 3] = vx; this.slab[b + 4] = vy; this.slab[b + 7] = age;
      this.vz[i] = vz;
      active++;
    }
    this.activeCount = active;
  }

  snapshot(): EngineFrame {
    const activeShot = (this.scene.storyboard ?? []).find((sh) => this.simTime >= sh.start_s && this.simTime <= sh.end_s);
    return {
      schema_version: "engine-frame-v1",
      sim_time_s: this.simTime,
      step_index: this.stepIdx,
      status: "OK",
      camera_position: [...this.camPos] as Vec3,
      camera_target: [...this.camTgt] as Vec3,
      camera_fov_deg: this.camFov,
      params: { ...this.params },
      node_transforms: { ...this.nodeTransforms },
      explode_factor: this.explodeOverride ?? this.explodeFactor,
      active_shot_id: activeShot?.id ?? null,
      active_shot_title: activeShot?.title ?? null,
      active_shot_caption: activeShot?.caption ?? null,
      particle_active_count: this.activeCount,
      particle_capacity: this.scene.solver.particle_capacity,
      particle_stride: PARTICLE_STRIDE,
      node_slab_count: this.compiledNodes.length, node_slab_stride: NODE_SLAB_STRIDE,
      cutaway_offset: this.cutawayOffset, cutaway_box_min: this.cutawayBoxMin, cutaway_box_max: this.cutawayBoxMax,
      sun_azimuth_deg: this.sunAzimuthDeg, sun_elevation_deg: this.sunElevationDeg,
      ...(this.network.isEmpty ? {} : (() => { const m = this.network.snapshotMaps(); return { network_flows: m.flows, network_potentials: m.potentials, network_levels: m.levels }; })()),
    };
  }
}
