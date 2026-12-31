import { buildStoryboardPreset, compileStoryboardToTracks, type StoryboardPresetId } from "../camera/storyboardPresets";
import type {
  LengthUnit, ParamSpec, RuleSpec, SceneIr, SimCompartmentSpec, SimFlowLinkSpec, SimScenarioSpec, Vec3,
} from "../contracts/ir";
import { applyMacroOperationsToScene, type MacroPatchOperation } from "./operations";
import { validateSceneIr } from "../contracts/validate";
import type { ImportDiagnostic } from "../import/types";
import { sceneIrToUxml } from "../import/uxml/uxmlWriter";
import {
  getAllPackGeomMacros, getAllPackSimMacros, getDefaultLinkForRouteKind, resolveSmartRouteKind,
} from "../packs";
import { compileMacroAssembly, type MacroAssemblyCompileResult, type MacroAssemblyV1 } from "./assemblyCompiler";
import { expandGeomMacroInstances } from "./geom/geomMacroEngine";
import type { MacroGeomDef, MacroGeomInstance, MacroSimTemplateSpec, ResolvedSocket } from "./geom/types";
import { expandSimMacroInstances } from "./sim/simMacroEngine";
import type { MacroSimDef, MacroSimInstance } from "./sim/types";
import { compileSocketRoutes, type SocketRouteSpec } from "./socketRouter";

export interface MacroPidLoopShorthand {
  id: string;
  label?: string;
  /** e.g. "E-101:shell_side.temp" or existing param id */
  measure: string;
  setpoint: number;
  setpoint_min?: number;
  setpoint_max?: number;
  /** e.g. "FCV-101.opening" or existing param id */
  manipulate: string;
  kp?: number;
  ki?: number;
  kd?: number;
  reverse_acting?: boolean;
}

export interface MacroScenarioShorthand {
  id: string;
  label: string;
  icon?: string;
  description?: string;
  overrides?: Record<string, number>;
  sun_elevation_deg?: number;
  explode_override?: number | null;
}

export interface MacroAssemblyV2 {
  schema_version: "macro-assembly-v2";
  operations?: MacroPatchOperation[];
  camera?: Partial<SceneIr["camera"]>;
  solver?: Partial<SceneIr["solver"]>;
  cutaway?: Partial<SceneIr["cutaway"]>;
  provenance?: "AI_BLUEPRINT_ILLUSTRATIVE" | "USER_AUTHORED";
  title: string;
  description?: string;
  domain_packs?: string[];
  units: { length: LengthUnit };
  geom_macros?: MacroGeomDef[];
  sim_macros?: MacroSimDef[];
  instances: MacroGeomInstance[];
  socket_routes?: SocketRouteSpec[];
  sim_instances?: MacroSimInstance[];
  pid_loops?: MacroPidLoopShorthand[];
  scenarios?: MacroScenarioShorthand[];
  lighting?: SceneIr["lighting"];
  animation_hints?: { cutaway_axis?: "x" | "y" | "z"; storyboard_preset?: StoryboardPresetId; duration_s?: number };
}

/** Built-in default sim_templates for core Process / Arch / Kids macros so AI chat gets physics automatically! */
const DEFAULT_SIM_TEMPLATES: Record<string, MacroSimTemplateSpec> = {
  "hx.shell_tube@1": {
    compartments: [
      { local_id: "shell_side", label: "HX Hot Shell", capacity: 60, initial_inventory: 36, potential_min: 0, potential_max: 12, scalars: { temp: 96 } },
      { local_id: "tube_side", label: "HX Cold Tubes", capacity: 60, initial_inventory: 32, potential_min: 0, potential_max: 12, scalars: { temp: 24 } },
    ],
    internal_links: [
      { local_id: "wall_hx", kind: "heat_transfer", exchange_scalar: "temp", from: "shell_side", to: "tube_side", conductance: 4.8 },
    ],
    socket_to_compartment: { shell_in: "shell_side", shell_out: "shell_side", tube_in: "tube_side", tube_out: "tube_side" },
    part_bindings: { shell_body: { compartment: "shell_side", field_scalar: "temp", colormap: "thermal", min: 20, max: 120, strength: 0.65 } },
  },
  "vessel.horizontal_drum@1": {
    compartments: [
      { local_id: "holdup", label: "Vessel Holdup", capacity: 100, initial_inventory: 55, potential_min: 0, potential_max: 12, scalars: { temp: 65 } },
    ],
    socket_to_compartment: { inlet: "holdup", vapor_outlet: "holdup", liquid_outlet: "holdup", relief: "holdup" },
    part_bindings: { shell: { compartment: "holdup", field_scalar: "temp", colormap: "thermal", min: 20, max: 120, strength: 0.55 } },
  },
  "column.distillation@1": {
    compartments: [
      { local_id: "column", label: "Column Inventory", capacity: 100, initial_inventory: 55, potential_min: 0, potential_max: 12, scalars: { temp: 88 } },
    ],
    socket_to_compartment: { feed: "column", overhead_vapor: "column", reflux_in: "column", bottoms_liquid: "column" },
    part_bindings: { col_shell: { compartment: "column", field_scalar: "temp", colormap: "thermal", min: 30, max: 130, strength: 0.58 } },
  },
  "univ.buffer_tank@1": {
    compartments: [
      { local_id: "tank", label: "Buffer Tank", capacity: 100, initial_inventory: 55, potential_min: 0, potential_max: 10, scalars: { temp: 50 } },
    ],
    socket_to_compartment: { inlet: "tank", outlet: "tank", vent: "tank" },
    part_bindings: { tank_shell: { compartment: "tank", field_scalar: "temp", colormap: "thermal", min: 15, max: 95, strength: 0.55 } },
  },
};

const safeKey = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, "_");

export function simulationTemplate(def: MacroGeomDef) {
  return def.sim_template ?? DEFAULT_SIM_TEMPLATES[def.macro_id];
}

function resolveRelationalPlacements(
  instances: MacroGeomInstance[],
  allGeomDefs: MacroGeomDef[],
): MacroGeomInstance[] {
  const defMap = new Map(allGeomDefs.map((d) => [d.macro_id, d]));
  const placedPos = new Map<string, Vec3>();
  return instances.map((inst, idx) => {
    const def = defMap.get(inst.macro_id);
    const defaultInputs: Record<string, number | boolean | string> = {};
    if (def) for (const [k, s] of Object.entries(def.inputs_schema)) defaultInputs[k] = s.default;
    const mergedInputs = { ...defaultInputs, ...(inst.inputs ?? {}) };

    let posMm: Vec3 | undefined = inst.pos_mm ? [...inst.pos_mm] : undefined;
    let attach = inst.attach;
    if (inst.place?.snap_socket && inst.place?.my_socket) {
      attach = { my_socket: inst.place.my_socket, to_socket: inst.place.snap_socket };
    } else if (!posMm && inst.place?.relative_to) {
      const base = placedPos.get(inst.place.relative_to) ?? [0, 0, 0];
      const off = inst.place.offset_mm ?? [4200, 0, 0];
      posMm = [base[0] + off[0], base[1] + off[1], base[2] + off[2]];
    }
    if (!posMm && !attach) {
      posMm = [idx * 4400 - Math.max(0, (instances.length - 1) * 2200), 0, 0];
    }
    if (posMm) placedPos.set(inst.id, posMm);
    return { ...inst, inputs: mergedInputs, pos_mm: posMm, attach };
  });
}

/**
 * Compiles either `macro-assembly-v2` (with relational `place`, `sim_template`, `pid_loops`,
 * and `scenarios`) OR legacy `macro-assembly-v1` directly into BOTH a live `SceneIr` AND a
 * complete `UXML-STUDIO-FULL` (`uxml-scene-v2`) XML document.
 */
export function compileMacroAssemblyV2ToUxml(
  raw: unknown,
  targetSceneUnit: "m" | "mm" | "ft" = "m",
  extraGeomMacros: MacroGeomDef[] = [],
  extraSimMacros: MacroSimDef[] = [],
): MacroAssemblyCompileResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_NOT_OBJECT", message: "Expected JSON object." }] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema_version === "macro-assembly-v1") {
    const v1 = compileMacroAssembly(raw, targetSceneUnit, [...getAllPackGeomMacros(), ...extraGeomMacros], [...getAllPackSimMacros(), ...extraSimMacros]);
    if (!v1.ok) return v1;
    return { ...v1, uxmlXml: sceneIrToUxml(v1.scene) };
  }
  if (obj.schema_version !== "macro-assembly-v2") {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_SCHEMA_VERSION", message: "Expected schema_version 'macro-assembly-v2' or 'macro-assembly-v1'." }] };
  }

  const asm = obj as unknown as MacroAssemblyV2;
  if (!asm.title || !asm.units?.length || !Array.isArray(asm.instances) || !asm.instances.length) {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_INCOMPLETE", message: "Requires title, units.length, and >= 1 instance." }] };
  }

  const allGeomDefs = [...getAllPackGeomMacros(), ...extraGeomMacros, ...(asm.geom_macros ?? [])];
  const allSimDefs = [...getAllPackSimMacros(), ...extraSimMacros, ...(asm.sim_macros ?? [])];
  const defMap = new Map(allGeomDefs.map((d) => [d.macro_id, d]));

  // 1. Resolve relational placement + default inputs
  const resolvedInstances = resolveRelationalPlacements(asm.instances, allGeomDefs);
  const geomRes = expandGeomMacroInstances(resolvedInstances, allGeomDefs, asm.units.length, targetSceneUnit);
  if (!geomRes.ok) return { ok: false, diagnostics: geomRes.diagnostics };

  // 2. Smart route_kind selection via socket compatibility rules when omitted
  const routes: SocketRouteSpec[] = (asm.socket_routes ?? []).map((rt) => {
    if (rt.route_kind) return rt;
    const sf = geomRes.sockets[rt.from_socket], st = geomRes.sockets[rt.to_socket];
    return { ...rt, route_kind: sf && st ? resolveSmartRouteKind(sf.role, st.role, "pipe") : "pipe" };
  });
  const routeRes = compileSocketRoutes(routes, geomRes.sockets, asm.units.length, targetSceneUnit);
  if (!routeRes.ok) return { ok: false, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics] };

  // 3. Expand explicit sim_instances
  const simRes = expandSimMacroInstances(asm.sim_instances ?? [], allSimDefs, geomRes.sockets, geomRes.partBounds, geomRes.nodeIdByPartFqn);
  if (!simRes.ok) return { ok: false, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics, ...simRes.diagnostics] };

  const materials = [...geomRes.materials], matIds = new Set(materials.map((m) => m.id));
  for (const m of routeRes.materials) if (!matIds.has(m.id)) { materials.push(m); matIds.add(m.id); }
  const allNodes = [...geomRes.nodes, ...routeRes.nodes].map((n) => {
    const patches = simRes.nodeBindingPatches.filter((p) => p.nodeId === n.id);
    if (!patches.length) return n;
    const merged = { ...(n.bindings ?? {}) };
    for (const p of patches) Object.assign(merged, p.bindings);
    return { ...n, bindings: merged };
  });

  const params: ParamSpec[] = [...simRes.params];
  const rules: RuleSpec[] = [...simRes.rules];
  const paramIds = new Set(params.map((p) => p.id));
  const addParam = (p: ParamSpec) => { if (!paramIds.has(p.id)) { params.push(p); paramIds.add(p.id); } };

  // 4. Expand MacroGeomDef.sim_template -> compartments, internal heat_transfer links, & node heatmaps
  const compartments: SimCompartmentSpec[] = [];
  const links: SimFlowLinkSpec[] = [];
  const compIds = new Set<string>();
  const socketToComp = new Map<string, string>();
  const aliasToParam = new Map<string, string>(); // e.g. "E-101:shell_side.temp" -> param id

  const ensureFallbackComp = (instId: string, idx: number): string => {
    const cid = safeKey(instId);
    if (!compIds.has(cid)) {
      compIds.add(cid);
      const tPid = `${cid}_temp`;
      addParam({ id: tPid, label: `${instId} Temp`, unit: "C", value: idx === 0 ? 85 : 28, min: 10, max: 150, provenance: "demo_illustrative", control: "readonly" });
      compartments.push({ id: cid, label: instId, capacity: 80, initial_inventory: 45, potential_min: 0, potential_max: 12, scalars: { temp: idx === 0 ? 85 : 28 }, scalar_params: { temp: tPid } });
      aliasToParam.set(`${instId}.temp`, tPid);
    }
    return cid;
  };

  for (const inst of resolvedInstances) {
    const def = defMap.get(inst.macro_id);
    const tpl = def && simulationTemplate(def);
    const isValve = inst.macro_id.includes("valve");
    const isPump = inst.macro_id.includes("pump");

    if (isPump) {
      const spId = `${safeKey(inst.id)}_speed`;
      addParam({ id: spId, label: `${inst.id} Speed`, unit: "x", value: 1.0, min: 0, max: 2.0, step: 0.05, provenance: "demo_illustrative", control: "slider" });
      aliasToParam.set(`${inst.id}.speed`, spId);
    }
    if (isValve) {
      const opId = `${safeKey(inst.id)}_opening`, hlId = `${safeKey(inst.id)}_health`, effId = `${safeKey(inst.id)}_eff_open`;
      addParam({ id: opId, label: `${inst.id} Command`, unit: "x", value: 0.75, min: 0, max: 1.0, step: 0.05, provenance: "demo_illustrative", control: "slider" });
      addParam({ id: hlId, label: `${inst.id} Health`, unit: "x", value: 1.0, min: 0, max: 1.0, step: 0.05, provenance: "demo_illustrative", control: "slider" });
      addParam({ id: effId, label: `${inst.id} Effective Open`, unit: "x", value: 0.75, min: 0, max: 1.0, provenance: "demo_illustrative", control: "readonly" });
      rules.push({ id: `r_${effId}`, kind: "expr", output_param: effId, expression: `${opId} * ${hlId}` });
      aliasToParam.set(`${inst.id}.opening`, opId);
      aliasToParam.set(`${inst.id}.health`, hlId);
      aliasToParam.set(`${inst.id}.eff_open`, effId);
    }

    if (!tpl) continue;
    for (const c of tpl.compartments) {
      const cid = safeKey(`${inst.id}_${c.local_id}`);
      if (compIds.has(cid)) continue;
      compIds.add(cid);
      const scalarParams: Record<string, string> = {};
      for (const [sk, sv] of Object.entries(c.scalars ?? {})) {
        const pid = `${cid}_${sk}`;
        addParam({ id: pid, label: `${inst.id} ${c.label ?? c.local_id} ${sk}`, unit: sk === "temp" ? "C" : "u", value: sv, min: 0, max: 200, provenance: "demo_illustrative", control: "readonly" });
        scalarParams[sk] = pid;
        aliasToParam.set(`${inst.id}:${c.local_id}.${sk}`, pid);
      }
      const lvlPid = `${cid}_level`;
      addParam({ id: lvlPid, label: `${inst.id} ${c.local_id} Level`, unit: "frac", value: c.initial_inventory / Math.max(c.capacity, 1), min: 0, max: 1, provenance: "demo_illustrative", control: "readonly" });
      aliasToParam.set(`${inst.id}:${c.local_id}.level`, lvlPid);
      compartments.push({
        id: cid, label: `${inst.id} ${c.label ?? c.local_id}`, capacity: c.capacity, initial_inventory: c.initial_inventory,
        potential_min: c.potential_min ?? 0, potential_max: c.potential_max ?? 12, is_boundary: c.is_boundary,
        scalars: { ...(c.scalars ?? {}) }, scalar_sources: c.scalar_sources, level_param: lvlPid, scalar_params: scalarParams,
      });
    }
    for (const lk of tpl.internal_links ?? []) {
      links.push({
        id: `L_${safeKey(inst.id)}_${safeKey(lk.local_id)}`,
        label: `${inst.id} ${lk.local_id}`,
        kind: lk.kind,
        exchange_scalar: lk.exchange_scalar,
        from_compartment: safeKey(`${inst.id}_${lk.from}`),
        to_compartment: safeKey(`${inst.id}_${lk.to}`),
        conductance: lk.conductance,
        one_way: lk.one_way,
        delay_s: lk.delay_s,
      });
    }
    for (const [sockName, localCid] of Object.entries(tpl.socket_to_compartment ?? {})) {
      socketToComp.set(`${inst.id}.${sockName}`, safeKey(`${inst.id}_${localCid}`));
    }
    for (const [partName, pb] of Object.entries(tpl.part_bindings ?? {})) {
      const nodeId = geomRes.nodeIdByPartFqn[`${inst.id}.${partName}`];
      const nd = allNodes.find((n) => n.id === nodeId);
      if (!nd) continue;
      const cid = pb.compartment ? safeKey(`${inst.id}_${pb.compartment}`) : undefined;
      const fieldPid = pb.compartment && pb.field_scalar ? aliasToParam.get(`${inst.id}:${pb.compartment}.${pb.field_scalar}`) : undefined;
      nd.bindings = {
        ...(nd.bindings ?? {}),
        ...(cid ? { compartment_id: cid } : {}),
        ...(fieldPid ? { field_param: fieldPid, field_colormap: pb.colormap ?? "thermal", field_min: pb.min ?? 20, field_max: pb.max ?? 120, field_strength: pb.strength ?? 0.65 } : {}),
      };
    }
  }

  // 5. Wire socket_routes into SimFlowLinkSpecs (using elevation_delta + pump boost + valve opening)
  routes.forEach((rt, idx) => {
    const sf = geomRes.sockets[rt.from_socket], st = geomRes.sockets[rt.to_socket];
    if (!sf || !st) return;
    const fromCid = socketToComp.get(rt.from_socket) ?? ensureFallbackComp(sf.instanceId, 0);
    const toCid = socketToComp.get(rt.to_socket) ?? ensureFallbackComp(st.instanceId, idx + 1);
    const defLk = getDefaultLinkForRouteKind(rt.route_kind ?? "pipe");
    const linkId = `L_${safeKey(rt.line_no)}`;
    const elevDelta = Math.round((st.posScene[1] - sf.posScene[1]) * 1000) / 1000;
    const boostPid = aliasToParam.get(`${sf.instanceId}.speed`);
    const openPid = aliasToParam.get(`${sf.instanceId}.eff_open`) ?? aliasToParam.get(`${st.instanceId}.eff_open`);
    links.push({
      id: linkId,
      label: `${rt.line_no} (${rt.from_socket} -> ${rt.to_socket})`,
      kind: defLk?.kind ?? "flow",
      exchange_scalar: defLk?.exchange_scalar,
      from_compartment: fromCid,
      to_compartment: toCid,
      conductance: defLk?.conductance ?? 3.8,
      exponent: defLk?.exponent ?? 0.5,
      elevation_delta: elevDelta,
      boost_param: boostPid,
      boost_gain: boostPid ? 4.0 : undefined,
      opening_param: openPid,
      delay_s: defLk?.delay_s,
      one_way: defLk?.one_way ?? true,
    });
    const slug = safeKey(rt.line_no);
    const rNode = allNodes.find((n) => n.id.includes(slug) && n.kind === "tube");
    if (rNode) rNode.bindings = { ...(rNode.bindings ?? {}), link_id: linkId };
  });

  // 6. Expand pid_loops[] shorthand
  for (const pl of asm.pid_loops ?? []) {
    const pvPid = aliasToParam.get(pl.measure) ?? pl.measure;
    const outPid = aliasToParam.get(pl.manipulate) ?? pl.manipulate;
    if (!paramIds.has(pvPid)) addParam({ id: pvPid, label: pl.measure, unit: "u", value: pl.setpoint, min: 0, max: Math.max(100, pl.setpoint * 2), provenance: "demo_illustrative", control: "readonly" });
    if (!paramIds.has(outPid)) addParam({ id: outPid, label: pl.manipulate, unit: "x", value: 0.5, min: 0, max: 1, provenance: "demo_illustrative", control: "readonly" });
    const spPid = `${safeKey(pl.id)}_sp`;
    addParam({ id: spPid, label: `${pl.label ?? pl.id} Setpoint`, unit: "u", value: pl.setpoint, min: pl.setpoint_min ?? 0, max: pl.setpoint_max ?? Math.max(100, pl.setpoint * 2), step: 1, provenance: "demo_illustrative", control: "slider" });
    rules.push({
      id: `r_pid_${safeKey(pl.id)}`,
      kind: "pid",
      input_param: pvPid,
      setpoint_param: spPid,
      output_param: outPid,
      kp: pl.kp ?? 0.15,
      ki: pl.ki ?? 0.04,
      kd: pl.kd ?? 0.01,
      bias: 0.5,
      out_min: 0.05,
      out_max: 1.0,
      reverse_acting: pl.reverse_acting ?? false,
    });
  }

  // 7. Map scenarios[] shorthand (resolving friendly aliases like "P-101.speed" -> "P_101_speed")
  const scenarios: SimScenarioSpec[] = (asm.scenarios ?? []).map((sc) => {
    const resolvedOverrides: Record<string, number> = {};
    for (const [k, v] of Object.entries(sc.overrides ?? {})) {
      const targetPid = aliasToParam.get(k) ?? k;
      if (paramIds.has(targetPid)) resolvedOverrides[targetPid] = v;
    }
    return {
      id: sc.id, label: sc.label, icon: sc.icon, description: sc.description,
      param_overrides: resolvedOverrides, sun_elevation_deg: sc.sun_elevation_deg, explode_override: sc.explode_override,
    };
  });

  const sceneId = `macro_v2_${asm.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 28) || "scene"}`;
  const durationS = Math.max(4, asm.animation_hints?.duration_s ?? 16);
  const scene: SceneIr = {
    schema_version: "motion-scene-ir-v1",
    scene_id: sceneId,
    title: asm.title,
    description: asm.description ?? `Compiled MacroAssemblyV2 (${resolvedInstances.length} blocks, ${routes.length} routes).`,
    provenance: asm.provenance === "USER_AUTHORED" ? "USER_AUTHORED" : "DEMO_ILLUSTRATIVE_ONLY",
    domain_packs: asm.domain_packs?.length ? asm.domain_packs : ["process-piping"],
    units: { length: targetSceneUnit, time: "s" },
    scope_notice: "Compiled declaratively from MacroAssemblyV2 + UXML-STUDIO-FULL.",
    solver: { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: simRes.emitters.length ? 600 : 0, rng_seed: 2101, duration_s: durationS, loop: true },
    params,
    rules,
    sim_network: compartments.length ? { compartments, links } : undefined,
    scenarios,
    lighting: asm.lighting ?? { preset: "studio", crease_edges: true, shadows: true },
    camera: { position: [0, 2.4, 13.5], target: [0, 0.5, 0], fov_deg: 38, projection: "perspective", path_mode: asm.animation_hints?.storyboard_preset ? "catmull_rom_spline" : "keyframe_linear" },
    cutaway: { enabled: true, mode: "plane", axis: asm.animation_hints?.cutaway_axis ?? "z", offset: 0.15, invert: false, cap_fill: true, cap_color: "#f97316", cap_hatch: true },
    materials,
    nodes: allNodes,
    emitters: simRes.emitters,
    colliders: [],
    annotations: [...routeRes.annotations, ...simRes.annotations],
    audio_cues: [],
    storyboard: [],
    macro_assembly: asm as unknown as Record<string, unknown>,
    timeline: { tracks: [] },
  };

  if (asm.animation_hints?.storyboard_preset) {
    const shots = buildStoryboardPreset(scene, asm.animation_hints.storyboard_preset);
    scene.storyboard = shots;
    const compiled = compileStoryboardToTracks(shots, [], true);
    scene.timeline.tracks = compiled.tracks;
    scene.solver.duration_s = Math.max(scene.solver.duration_s, compiled.maxDuration);
  }

  Object.assign(scene.camera, asm.camera);
  Object.assign(scene.solver, asm.solver);
  Object.assign(scene.cutaway, asm.cutaway);
  if (asm.operations !== undefined && !Array.isArray(asm.operations)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "OPS_INVALID", message: "Expected operations array." }] };
  }
  const applied = applyMacroOperationsToScene(scene, asm.operations ?? [], {
    sockets: geomRes.sockets, nodeIdByPartFqn: geomRes.nodeIdByPartFqn,
  });
  if (!applied.ok) return applied;
  const valid = validateSceneIr(applied.scene);
  if (!valid.ok) {
    return { ok: false, diagnostics: valid.issues.map((i) => ({ severity: "error", code: "MACRO_V2_IR_INVALID", message: `${i.path}: ${i.message}` })) };
  }

  const uxmlXml = sceneIrToUxml(valid.scene, {
    preservedTopology: {
      pipelines: routeRes.uxmlPipelines,
      components: [...geomRes.uxmlComponents, ...routeRes.uxmlComponents],
      anchors: [...geomRes.uxmlAnchors, ...routeRes.uxmlAnchors],
      ports: [...geomRes.uxmlPorts, ...routeRes.uxmlPorts],
      segments: routeRes.uxmlSegments,
      supports: routeRes.uxmlSupports,
    },
  });

  const geomCounts: Record<string, number> = { ...geomRes.counts };
  for (const [k, v] of Object.entries(routeRes.counts)) geomCounts[k] = (geomCounts[k] ?? 0) + v;

  return {
    ok: true,
    scene: valid.scene,
    uxmlXml,
    sockets: geomRes.sockets,
    nodeIdByPartFqn: geomRes.nodeIdByPartFqn,
    geomCounts,
    diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics, ...simRes.diagnostics],
  };
}
