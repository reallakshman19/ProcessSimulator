import * as THREE from "three";
import type { LengthUnit, MaterialSpec, NodeBindingsSpec, NodeSpec, RevealAxis, Vec3 } from "../../contracts/ir";
import type { ImportDiagnostic } from "../../import/types";
import { unitScaleFactor } from "../../import/unitScale";
import type { UxmlAnchor, UxmlComponent, UxmlPort } from "../../import/uxml/types";
import { evalMathExpr, evalNumOrExpr } from "../exprEval";
import { getAllPackGeomMacros } from "../../packs";
import type { CompiledGeomResult, ExprNum, ExprVec3, MacroGeomDef, MacroGeomInstance, PartWorldBounds, ResolvedSocket } from "./types";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const evalVec3Expr = (ev: ExprVec3 | undefined, vars: Record<string, number>, fb: Vec3): Vec3 =>
  ev ? [evalNumOrExpr(ev[0], vars, fb[0]), evalNumOrExpr(ev[1], vars, fb[1]), evalNumOrExpr(ev[2], vars, fb[2])] : fb;

function evalGeomObject(rawGeom: Record<string, unknown> | undefined, vars: Record<string, number>, scale: number): Record<string, unknown> {
  if (!rawGeom) return {};
  const out: Record<string, unknown> = {}, NON_LEN = new Set(["segments", "turns", "tubular_segments", "phi_length_deg", "closed", "corner_mode", "bottom_frac", "top_frac", "turbulence"]), STR_FIELDS = new Set(["corner_mode", "axis", "mode", "container_shape", "meniscus_color"]);
  for (const [k, v] of Object.entries(rawGeom)) {
    if ((k === "profile" || k === "shape") && Array.isArray(v)) out[k] = v.map((p) => [r3(evalNumOrExpr((p as [ExprNum, ExprNum])[0], vars, 0) * scale), r3(evalNumOrExpr((p as [ExprNum, ExprNum])[1], vars, 0) * scale)]);
    else if (k === "holes" && Array.isArray(v)) out.holes = v.map((h) => (h as [ExprNum, ExprNum][]).map((p) => [r3(evalNumOrExpr(p[0], vars, 0) * scale), r3(evalNumOrExpr(p[1], vars, 0) * scale)]));
    else if (k === "points" && Array.isArray(v)) out.points = v.map((pt) => [r3(evalNumOrExpr((pt as ExprVec3)[0], vars, 0) * scale), r3(evalNumOrExpr((pt as ExprVec3)[1], vars, 0) * scale), r3(evalNumOrExpr((pt as ExprVec3)[2], vars, 0) * scale)]);
    else if (typeof v === "number" || typeof v === "string") out[k] = STR_FIELDS.has(k) ? v : (NON_LEN.has(k) ? r3(evalNumOrExpr(v, vars, 0)) : r3(evalNumOrExpr(v, vars, 0) * scale));
    else out[k] = v;
  }
  if (typeof out.circle_outer_r === "number" && !out.shape) {
    const rOut = Math.max(0.02, out.circle_outer_r as number), segs = Math.max(12, Math.round((out.segments as number) || 24)), shape: [number, number][] = [];
    for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2; shape.push([r3(Math.cos(a) * rOut), r3(Math.sin(a) * rOut)]); }
    out.shape = shape;
    if (typeof out.circle_inner_r === "number" && (out.circle_inner_r as number) > 0.005 && (out.circle_inner_r as number) < rOut * 0.98) {
      const rIn = out.circle_inner_r as number, hole: [number, number][] = [];
      for (let i = segs - 1; i >= 0; i--) { const a = (i / segs) * Math.PI * 2; hole.push([r3(Math.cos(a) * rIn), r3(Math.sin(a) * rIn)]); }
      out.holes = [hole];
    }
    delete out.circle_outer_r; delete out.circle_inner_r;
  }
  return out;
}

function estimatePartHalfExtents(op: string, geom: Record<string, unknown>): Vec3 {
  if (op === "revolve_profile" && Array.isArray(geom.profile)) { const p = geom.profile as [number, number][], mr = Math.max(0.1, ...p.map((x) => Math.abs(x[0]))), ys = p.map((x) => x[1]); return [r3(mr), r3(Math.max(0.1, Math.max(...ys) - Math.min(...ys)) * 0.5), r3(mr)]; }
  if (op === "extrude_profile" && Array.isArray(geom.shape)) { const s = geom.shape as [number, number][], xs = s.map((x) => x[0]), ys = s.map((x) => x[1]); return [r3((Math.max(...xs) - Math.min(...xs)) * 0.5), r3((Math.max(...ys) - Math.min(...ys)) * 0.5), r3(Number(geom.depth ?? 0.1) * 0.5)]; }
  if (op === "capsule") { const r = Number(geom.radius ?? 1), l = Number(geom.length ?? 2); return [r3(r), r3(l * 0.5 + r), r3(r)]; }
  if (op === "cylinder") { const r = Math.max(Number(geom.radius ?? 0), Number(geom.radius_top ?? 0), Number(geom.radius_bottom ?? 0), 0.2); return [r3(r), r3(Number(geom.height ?? 1) * 0.5), r3(r)]; }
  if (op === "torus") { const r = Number(geom.radius ?? 1), t = Number(geom.tube ?? 0.2); return [r3(r + t), r3(r + t), r3(t)]; }
  return [r3(Number(geom.width ?? 1) * 0.5), r3(Number(geom.height ?? geom.max_height ?? 1) * 0.5), r3(Number(geom.depth ?? 1) * 0.5)];
}

export function expandGeomMacroInstances(instances: MacroGeomInstance[], customMacros: MacroGeomDef[], sourceUnit: LengthUnit, targetSceneUnit: "m" | "mm" | "ft"): CompiledGeomResult {
  const diags: ImportDiagnostic[] = [], registry = new Map<string, MacroGeomDef>();
  for (const m of getAllPackGeomMacros()) registry.set(m.macro_id, m);
  for (const m of customMacros) {
    if (m.schema_version !== "macro-geom-v1" || !m.macro_id || !Array.isArray(m.parts) || !m.parts.length) return { ok: false, diagnostics: [{ severity: "error", code: "MACRO_GEOM_SCHEMA", message: `Invalid custom geom macro '${String(m.macro_id)}'.` }] };
    registry.set(m.macro_id, m);
  }
  const scale = unitScaleFactor(sourceUnit, targetSceneUnit);
  const materials: MaterialSpec[] = [], matSet = new Set<string>(), nodes: NodeSpec[] = [];
  const sockets: Record<string, ResolvedSocket> = {}, partBounds: Record<string, PartWorldBounds> = {}, nodeIdByPartFqn: Record<string, string> = {}, counts: Record<string, number> = {};
  const uxmlComponents: UxmlComponent[] = [], uxmlAnchors: UxmlAnchor[] = [], uxmlPorts: UxmlPort[] = [];

  for (const inst of instances) {
    const macro = registry.get(inst.macro_id);
    if (!macro) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_GEOM_MACRO", message: `Unknown macro_id '${inst.macro_id}'.` }] };
    const vars: Record<string, number> = {};
    for (const [k, spec] of Object.entries(macro.inputs_schema)) {
      const raw = inst.inputs?.[k] ?? spec.default;
      if (spec.type === "boolean") vars[`$in.${k}`] = raw ? 1 : 0;
      else if (spec.type === "number" || spec.type === "integer") {
        const num = Number(raw);
        if (!Number.isFinite(num)) return { ok: false, diagnostics: [{ severity: "error", code: "MACRO_INPUT_NAN", message: `'${inst.id}.${k}' non-finite.` }] };
        if ((spec.min !== undefined && num < spec.min) || (spec.max !== undefined && num > spec.max)) return { ok: false, diagnostics: [{ severity: "error", code: "MACRO_INPUT_RANGE", message: `'${inst.id}.${k}'=${num} out of [${spec.min}, ${spec.max}].` }] };
        vars[`$in.${k}`] = spec.type === "integer" ? Math.round(num) : num;
      }
    }
    const instMatMap = new Map<string, string>();
    for (const m of macro.materials ?? []) {
      const mid = `m_${inst.id}_${m.id ?? "mat"}`.replace(/[^a-zA-Z0-9_]/g, "_");
      instMatMap.set(m.id ?? "mat", mid);
      if (!matSet.has(mid)) { matSet.add(mid); materials.push({ id: mid, preset: m.preset ?? "steel", color: m.color ?? "#94a3b8", emissive: m.emissive, metalness: m.metalness ?? 0.58, roughness: m.roughness ?? 0.36, opacity: m.opacity ?? 1, wave_amp: m.wave_amp, wave_speed: m.wave_speed, flow_stripe: m.flow_stripe, flow_speed: m.flow_speed, flow_color: m.flow_color, hatch_pattern: m.hatch_pattern, edge_outline: m.edge_outline }); }
    }
    const fallbackMat = materials[0]?.id ?? "m_default";
    if (!matSet.has(fallbackMat)) { matSet.add(fallbackMat); materials.push({ id: fallbackMat, preset: "steel", color: "#94a3b8", metalness: 0.58, roughness: 0.38, opacity: 1 }); }

    let rootPosMm: Vec3 = inst.pos_mm ? [...inst.pos_mm] : [0, 0, 0], rootRotDeg: Vec3 = inst.rot_deg ? [...inst.rot_deg] : [0, 0, 0];
    if (inst.attach) {
      const tSock = sockets[inst.attach.to_socket], mSock = macro.sockets[inst.attach.my_socket];
      if (!tSock) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_ATTACH_SOCKET", message: `attach.to_socket '${inst.attach.to_socket}' not found.` }] };
      if (!mSock) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_MY_SOCKET", message: `Missing socket '${inst.attach.my_socket}'.` }] };
      const mlPos = evalVec3Expr(mSock.pos, vars, [0, 0, 0]), mlDir = new THREE.Vector3(...evalVec3Expr(mSock.dir, vars, [0, -1, 0])).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(mlDir.clone().negate(), new THREE.Vector3(...tSock.dirWorld).normalize());
      const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
      rootRotDeg = [r3(e.x * RAD2DEG), r3(e.y * RAD2DEG), r3(e.z * RAD2DEG)];
      const off = new THREE.Vector3(...mlPos).applyQuaternion(q);
      rootPosMm = [r3(tSock.posMm[0] - off.x), r3(tSock.posMm[1] - off.y), r3(tSock.posMm[2] - off.z)];
    }

    const rootQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rootRotDeg[0] * DEG2RAD, rootRotDeg[1] * DEG2RAD, rootRotDeg[2] * DEG2RAD, "XYZ"));
    const rootPosScene: Vec3 = r3v([rootPosMm[0] * scale, rootPosMm[1] * scale, rootPosMm[2] * scale]), rootNodeId = `inst_${inst.id}`.replace(/[^a-zA-Z0-9_]/g, "_");
    nodes.push({ id: rootNodeId, parent_id: null, name: inst.name || `${inst.id} (${macro.title})`, kind: "group", position: rootPosScene, rotation_deg: rootRotDeg, scale: [1, 1, 1], visible: true });

    const localPartNodeId = new Map<string, string>(), instCutaway = vars["$in.cutaway"] !== undefined ? vars["$in.cutaway"] !== 0 : true;
    for (const part of macro.parts) {
      if (part.when) { try { if (evalMathExpr(part.when, vars) === 0) continue; } catch (e) { return { ok: false, diagnostics: [{ severity: "error", code: "MACRO_EXPR_ERR", message: String(e) }] }; } }
      const rep = part.repeat, count = rep ? Math.max(1, Math.min(64, Math.round(evalNumOrExpr(rep.count, vars, 1)))) : 1;
      for (let i = 0; i < count; i++) {
        const lv: Record<string, number> = { ...vars, $i: i, $n: count };
        let bPos = evalVec3Expr(part.pos, lv, [0, 0, 0]), bRot = evalVec3Expr(part.rot_deg, lv, [0, 0, 0]);
        const bScl = evalVec3Expr(part.scale, lv, [1, 1, 1]), bExp = part.explode ? evalVec3Expr(part.explode, lv, [0, 0, 0]) : undefined, gObj = evalGeomObject(part.geom, lv, scale);
        if (rep) {
          if (rep.mode === "linear") { const st = evalVec3Expr(rep.step_pos, lv, [0, 0, 0]); bPos = [bPos[0] + st[0] * i, bPos[1] + st[1] * i, bPos[2] + st[2] * i]; }
          else {
            const rad = evalNumOrExpr(rep.radius, lv, 500), sd = evalNumOrExpr(rep.start_deg, lv, 0), sw = evalNumOrExpr(rep.sweep_deg, lv, 360), angD = sd + (sw * i) / count, ang = angD * DEG2RAD;
            if (rep.mode === "polar_z") { bPos = [bPos[0] + Math.cos(ang) * rad, bPos[1] + Math.sin(ang) * rad, bPos[2]]; bRot = [bRot[0], bRot[1], r3(bRot[2] + angD)]; }
            else if (rep.mode === "polar_y") { bPos = [bPos[0] + Math.cos(ang) * rad, bPos[1], bPos[2] + Math.sin(ang) * rad]; bRot = [bRot[0], r3(bRot[1] - angD), bRot[2]]; }
            else { bPos = [bPos[0], bPos[1] + Math.cos(ang) * rad, bPos[2] + Math.sin(ang) * rad]; bRot = [r3(bRot[0] + angD), bRot[1], bRot[2]]; }
          }
        }
        const nid = `${rootNodeId}_${part.id}${rep ? `_${i}` : ""}`.replace(/[^a-zA-Z0-9_]/g, "_");
        const parentId = part.parent && localPartNodeId.has(part.parent) ? localPartNodeId.get(part.parent)! : rootNodeId;
        if (i === 0) { localPartNodeId.set(part.id, nid); nodeIdByPartFqn[`${inst.id}.${part.id}`] = nid; }
        const lpS: Vec3 = r3v([bPos[0] * scale, bPos[1] * scale, bPos[2] * scale]), expS = bExp ? r3v([bExp[0] * scale, bExp[1] * scale, bExp[2] * scale]) : undefined;
        const matId = part.material ? (instMatMap.get(part.material) ?? fallbackMat) : (part.op === "group" ? undefined : fallbackMat);
        const bPiv = part.pivot ? evalVec3Expr(part.pivot, lv, [0, 0, 0]) : undefined;
        const pivS = bPiv ? r3v([bPiv[0] * scale, bPiv[1] * scale, bPiv[2] * scale]) : undefined;
        const instanceKey = part.instanced ? `${macro.macro_id}::${part.id}::${matId ?? "none"}::${JSON.stringify(gObj)}` : undefined;
        const isVis = part.visible === undefined ? true : typeof part.visible === "boolean" ? part.visible : evalNumOrExpr(part.visible, lv, 1) !== 0;
        const partReveal = part.reveal ? { axis: (part.reveal.axis as RevealAxis) || "y", progress: part.reveal.progress !== undefined ? Math.max(0, Math.min(1, r3(evalNumOrExpr(part.reveal.progress, lv, 1)))) : undefined } : undefined;
        let partBindings: NodeBindingsSpec | undefined;
        if (part.bindings) {
          partBindings = {};
          for (const [bk, bv] of Object.entries(part.bindings)) {
            if (typeof bv === "string" && bv.includes("$in.")) {
              const rep = bv.replace(/\$in\.([A-Za-z0-9_]+)/g, (_, k) => (lv[`$in.${k}`] !== undefined ? String(lv[`$in.${k}`]) : "0"));
              const numTry = Number(rep);
              (partBindings as Record<string, unknown>)[bk] = Number.isFinite(numTry) && (bk.endsWith("_s") || bk.endsWith("_deg") || bk.endsWith("_scale") || bk.endsWith("_threshold")) ? numTry : rep;
            } else {
              (partBindings as Record<string, unknown>)[bk] = bv;
            }
          }
        }
        nodes.push({ id: nid, parent_id: parentId, name: `${part.name || part.id}${rep ? ` #${i + 1}` : ""}`, kind: part.op, material_id: matId, position: lpS, rotation_deg: bRot, scale: bScl, visible: isVis, clippable: part.clippable ? instCutaway : false, clip_mask: part.clip_mask, explode_vector: expS, pivot: pivS, tags: part.tags ? [...part.tags] : undefined, instance_key: instanceKey, reveal: partReveal, geom: gObj, bindings: partBindings });
        if (i === 0) { const wPos = new THREE.Vector3(...lpS).applyQuaternion(rootQuat).add(new THREE.Vector3(...rootPosScene)); partBounds[`${inst.id}.${part.id}`] = { fqn: `${inst.id}.${part.id}`, nodeId: nid, center: r3v([wPos.x, wPos.y, wPos.z]), halfExtents: estimatePartHalfExtents(part.op, gObj) }; }
        counts[part.op] = (counts[part.op] ?? 0) + 1;
      }
    }

    const compAncIds = [`${inst.id}_POS`], compPortIds: string[] = [];
    uxmlAnchors.push({ id: `${inst.id}_POS`, componentId: inst.id, role: "POS", point: { x: r3(rootPosMm[0]), y: r3(rootPosMm[1]), z: r3(rootPosMm[2]) }, confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
    for (const [sName, sSpec] of Object.entries(macro.sockets)) {
      const lMm = evalVec3Expr(sSpec.pos, vars, [0, 0, 0]), lDir = new THREE.Vector3(...evalVec3Expr(sSpec.dir, vars, [0, 1, 0])).normalize();
      const wMm = new THREE.Vector3(...lMm).applyQuaternion(rootQuat).add(new THREE.Vector3(...rootPosMm)), wDir = lDir.clone().applyQuaternion(rootQuat).normalize();
      const bMm = evalNumOrExpr(sSpec.bore_mm, vars, 200), fqn = `${inst.id}.${sName}`, aid = `${inst.id}_${sName}`, pid = `${inst.id}_PORT_${sName}`;
      sockets[fqn] = { fqn, instanceId: inst.id, socketName: sName, role: sSpec.role ?? "SOCKET", posMm: r3v([wMm.x, wMm.y, wMm.z]), posScene: r3v([wMm.x * scale, wMm.y * scale, wMm.z * scale]), dirWorld: r3v([wDir.x, wDir.y, wDir.z]), boreMm: r3(bMm), boreScene: r3(bMm * scale), nodeId: sSpec.node_part ? localPartNodeId.get(sSpec.node_part) : rootNodeId, uxmlPortId: pid };
      uxmlAnchors.push({ id: aid, componentId: inst.id, role: sSpec.role ?? sName.toUpperCase(), point: { x: r3(wMm.x), y: r3(wMm.y), z: r3(wMm.z) }, confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
      uxmlPorts.push({ id: pid, componentId: inst.id, anchorId: aid, role: sSpec.role ?? sName.toUpperCase(), point: { x: r3(wMm.x), y: r3(wMm.y), z: r3(wMm.z) }, bore: r3(bMm), connectedPortId: null });
      compAncIds.push(aid); compPortIds.push(pid);
    }
    uxmlComponents.push({ id: inst.id, type: macro.uxml_type ?? "EQUIPMENT_MACRO", normalizedType: macro.uxml_type ?? "EQUIPMENT_MACRO", pipelineRef: inst.id, name: inst.name || `${inst.id} (${macro.macro_id})`, derived: { isConceptualBlueprint: true, macro_id: macro.macro_id, macro_inputs: inst.inputs }, anchorIds: compAncIds, portIds: compPortIds, confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
  }
  diags.push({ severity: "info", code: "GEOM_MACRO_OK", message: `Expanded ${instances.length} geom macro(s) -> ${nodes.length} nodes, ${Object.keys(sockets).length} sockets.` });
  return { ok: true, materials, nodes, sockets, partBounds, nodeIdByPartFqn, uxmlComponents, uxmlAnchors, uxmlPorts, counts, diagnostics: diags };
}
