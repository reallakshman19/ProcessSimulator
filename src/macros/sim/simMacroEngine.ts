import type { AnnotationSpec, AudioCueSpec, ColliderSpec, EmitterSpec, ParamSpec, RuleSpec, Vec3 } from "../../contracts/ir";
import type { ImportDiagnostic } from "../../import/types";
import { evalNumOrExpr, extractExprIdentifiers, validateMathExpr } from "../exprEval";
import type { PartWorldBounds, ResolvedSocket } from "../geom/types";
import { getAllPackSimMacros } from "../../packs";
import type { CompiledSimResult, MacroSimDef, MacroSimInstance, NodeBindingPatch } from "./types";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const substituteInVars = (expr: string, inVars: Record<string, number>) => expr.replace(/\$in\.([A-Za-z0-9_]+)/g, (_, key) => (Number.isFinite(inVars[`$in.${key}`]) ? String(inVars[`$in.${key}`]) : "0"));
const namespaceExprIdents = (expr: string, localIds: Set<string>, prefix: string) => expr.replace(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (m) => (localIds.has(m) ? `${prefix}${m}` : m));

function topoSortAlgebraicRules(rules: RuleSpec[]): { ok: true; ordered: RuleSpec[] } | { ok: false; cycleParam: string } {
  const algKinds = new Set(["expr", "table_1d", "linear_map", "clamp"]), producer = new Map<string, RuleSpec>();
  for (const r of rules) if (algKinds.has(r.kind)) producer.set(r.output_param, r);
  const depsOf = (r: RuleSpec): string[] => r.kind === "expr" && r.expression ? extractExprIdentifiers(r.expression).filter((id) => producer.has(id)) : (r.input_param && producer.has(r.input_param) ? [r.input_param] : []);
  const state = new Map<string, 0 | 1 | 2>(), orderedAlg: RuleSpec[] = [];
  const visit = (p: string): string | null => {
    const st = state.get(p) ?? 0; if (st === 1) return p; if (st === 2) return null;
    state.set(p, 1); for (const d of depsOf(producer.get(p)!)) { const cyc = visit(d); if (cyc) return cyc; }
    state.set(p, 2); orderedAlg.push(producer.get(p)!); return null;
  };
  for (const p of producer.keys()) { const cyc = visit(p); if (cyc) return { ok: false, cycleParam: cyc }; }
  return { ok: true, ordered: [...orderedAlg, ...rules.filter((r) => !algKinds.has(r.kind))] };
}

export function expandSimMacroInstances(simInstances: MacroSimInstance[], customSimMacros: MacroSimDef[], sockets: Record<string, ResolvedSocket>, partBounds: Record<string, PartWorldBounds>, nodeIdByPartFqn: Record<string, string>): CompiledSimResult {
  const diags: ImportDiagnostic[] = [], registry = new Map<string, MacroSimDef>();
  for (const m of getAllPackSimMacros()) registry.set(m.macro_id, m);
  for (const m of customSimMacros) { if (m.schema_version !== "macro-sim-v1" || !m.macro_id) return { ok: false, diagnostics: [{ severity: "error", code: "MACRO_SIM_SCHEMA", message: `Invalid custom sim macro.` }] }; registry.set(m.macro_id, m); }
  const params: ParamSpec[] = [], rules: RuleSpec[] = [], emitters: EmitterSpec[] = [], colliders: ColliderSpec[] = [], annotations: AnnotationSpec[] = [], audio_cues: AudioCueSpec[] = [], nodeBindingPatches: NodeBindingPatch[] = [];

  for (const inst of simInstances) {
    const macro = registry.get(inst.macro_id);
    if (!macro) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_SIM_MACRO", message: `Unknown sim macro '${inst.macro_id}'.` }] };
    for (const reqSock of macro.required_sockets) {
      const fqn = inst.socket_map?.[reqSock];
      if (!fqn || !sockets[fqn]) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_GEOM_SOCKET", message: `Sim '${inst.id}' missing socket '${reqSock}' -> '${fqn ?? "(missing)"}'.` }] };
    }
    const inVars: Record<string, number> = {};
    for (const [k, spec] of Object.entries(macro.inputs_schema ?? {})) {
      const num = Number(inst.inputs?.[k] ?? spec.default);
      if (!Number.isFinite(num)) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_INPUT_NAN", message: `Sim '${inst.id}.${k}' non-finite.` }] };
      if ((spec.min !== undefined && num < spec.min) || (spec.max !== undefined && num > spec.max)) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_INPUT_RANGE", message: `Sim '${inst.id}.${k}'=${num} out of range.` }] };
      inVars[`$in.${k}`] = num;
    }
    const prefix = simInstances.length > 1 ? `${inst.id}_` : "";
    const localIds = new Set<string>([...macro.controls.map((c) => c.id), ...macro.states.map((s) => s.id)]);
    const nsId = (id?: string) => (id && localIds.has(id) ? `${prefix}${id}` : id);

    for (const c of macro.controls) {
      const v = r3(evalNumOrExpr(c.value, inVars, 0)), lo = r3(evalNumOrExpr(c.min, inVars, 0)), hi = r3(evalNumOrExpr(c.max, inVars, 1));
      if (!Number.isFinite(v) || !Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_PARAM_RANGE", message: `Control '${inst.id}.${c.id}' invalid bounds.` }] };
      params.push({ id: `${prefix}${c.id}`, label: c.label, unit: c.unit, value: v, min: lo, max: hi, step: c.step, provenance: "demo_illustrative", control: c.control });
    }
    for (const s of macro.states) {
      const v = r3(evalNumOrExpr(s.value, inVars, 0)), lo = r3(evalNumOrExpr(s.min, inVars, 0)), hi = r3(evalNumOrExpr(s.max, inVars, 100));
      if (!Number.isFinite(v) || !Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_PARAM_RANGE", message: `State '${inst.id}.${s.id}' invalid bounds.` }] };
      params.push({ id: `${prefix}${s.id}`, label: s.label, unit: s.unit, value: v, min: lo, max: hi, provenance: "demo_illustrative", control: "readonly" });
    }

    const evalMathExprSafe = (expr: string, vars: Record<string, number>): number | undefined => {
      try { const v = evalNumOrExpr(expr, vars, NaN); return Number.isFinite(v) ? v : undefined; } catch { return undefined; }
    };
    const resolveRuleNum = (raw: unknown): number | undefined => {
      if (typeof raw === "number" && Number.isFinite(raw)) return raw;
      if (typeof raw === "string") return evalMathExprSafe(raw, inVars);
      return undefined;
    };

    const instRules: RuleSpec[] = [];
    for (const r of macro.rules) {
      // The numeric fields below are resolved from template expressions before use.
      const {amplitude, frequency_hz, ...literal} = r;
      const cloned: RuleSpec = { ...literal, id: `${prefix}${r.id}`, input_param: nsId(r.input_param), inlet_param: nsId(r.inlet_param), outlet_param: nsId(r.outlet_param), relief_param: nsId(r.relief_param), output_param: `${prefix}${r.output_param}`, state_param: nsId(r.state_param), setpoint_param: nsId(r.setpoint_param) };
      for (const fld of ["set_high", "reset_low", "open_time_s", "close_time_s", "in_min", "in_max", "out_min", "out_max", "gain", "amplitude", "frequency_hz", "bias", "setpoint", "kp", "ki", "kd"] as const) {
        const rawVal = (r as unknown as Record<string, unknown>)[fld];
        if (rawVal !== undefined) {
          const resolved = resolveRuleNum(rawVal);
          if (resolved === undefined) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_EXPR_INVALID", message: `Sim rule '${cloned.id}.${fld}' invalid expression '${String(rawVal)}'.` }] };
          (cloned as unknown as Record<string, unknown>)[fld] = resolved;
        }
      }
      if (cloned.kind === "threshold_hysteresis") {
        if (typeof (r as unknown as Record<string, unknown>).set_high !== "string" && inVars["$in.set_pressure_bar"] !== undefined) cloned.set_high = inVars["$in.set_pressure_bar"];
        if (typeof (r as unknown as Record<string, unknown>).reset_low !== "string" && inVars["$in.reset_pressure_bar"] !== undefined) cloned.reset_low = inVars["$in.reset_pressure_bar"];
      }
      if (cloned.kind === "expr" && cloned.expression) {
        cloned.expression = namespaceExprIdents(substituteInVars(cloned.expression, inVars), localIds, prefix);
        const chk = validateMathExpr(cloned.expression);
        if (!chk.ok) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_EXPR_INVALID", message: `Sim rule '${cloned.id}': ${chk.error}` }] };
      }
      instRules.push(cloned);
    }
    const sorted = topoSortAlgebraicRules(instRules);
    if (!sorted.ok) return { ok: false, diagnostics: [{ severity: "error", code: "SIM_RULE_CYCLE", message: `Algebraic cycle on '${sorted.cycleParam}' in '${inst.id}'.` }] };
    rules.push(...sorted.ordered);

    for (const b of macro.socket_bindings ?? []) {
      const cfg = (b.config ?? {}) as Record<string, unknown>;
      if (b.kind === "emitter_at_socket" && b.socket) {
        const sock = sockets[inst.socket_map[b.socket]]; if (!sock) continue;
        const flip = cfg.flip_dir ? -1 : 1;
        emitters.push({ id: `${prefix}${String(cfg.id ?? `em_${b.socket}`)}`, origin: [...sock.posScene] as Vec3, jitter: [r3(Math.max(0.03, sock.boreScene * 0.22)), r3(Math.max(0.03, sock.boreScene * 0.22)), r3(Math.max(0.03, sock.boreScene * 0.22))], direction: [r3(sock.dirWorld[0] * flip), r3(sock.dirWorld[1] * flip), r3(sock.dirWorld[2] * flip)], spread_deg: Number(cfg.spread_deg ?? 16), speed_min: Number(cfg.speed_min ?? 1.8), speed_max: Number(cfg.speed_max ?? 2.8), rate_per_s: Number(cfg.rate_per_s ?? 55), life_s: Number(cfg.life_s ?? 1.8), size: Number(cfg.size ?? 0.085), phase_id: Number(cfg.phase_id ?? 0), color: String(cfg.color ?? "#38bdf8"), gravity: (Array.isArray(cfg.gravity) ? cfg.gravity : [0, -1.2, 0]) as Vec3, drag: Number(cfg.drag ?? 0.15), rate_param: nsId(cfg.rate_param as string | undefined), speed_param: nsId(cfg.speed_param as string | undefined), ...(typeof cfg.style === "string" ? { style: cfg.style as EmitterSpec["style"] } : {}), ...(typeof cfg.glow === "number" ? { glow: cfg.glow } : {}) });
      } else if (b.kind === "collider_from_part" && b.part) {
        const pFqn = inst.part_map?.[b.part] ?? (partBounds[b.part] ? b.part : undefined), bnd = pFqn ? partBounds[pFqn] : undefined, m = Number(cfg.margin ?? 2.5);
        colliders.push({ id: `${prefix}col_${b.part}`, kind: (cfg.kind as ColliderSpec["kind"]) ?? "kill_outside", center: bnd ? bnd.center : [0, 0, 0], half_extents: bnd ? [r3(bnd.halfExtents[0] + m), r3(bnd.halfExtents[1] + m), r3(bnd.halfExtents[2] + m)] : [10, 8, 6], restitution: Number(cfg.restitution ?? 0) });
      } else if (b.kind === "drive_node" && b.part) {
        const pFqn = inst.part_map?.[b.part] ?? (nodeIdByPartFqn[b.part] ? b.part : undefined), nid = (pFqn ? nodeIdByPartFqn[pFqn] : undefined) ?? (b.part && !b.part.includes(".") ? undefined : undefined); if (!nid) continue;
        const patched: Record<string, unknown> = {};
        for (const [bk, bv] of Object.entries(cfg)) patched[bk] = typeof bv === "string" && bk.endsWith("_param") ? nsId(bv) : bv;
        nodeBindingPatches.push({ nodeId: nid, bindings: patched });
      } else if (b.kind === "instrument_at_socket" && b.socket) {
        const sock = sockets[inst.socket_map[b.socket]]; if (!sock) continue;
        annotations.push({ id: `${prefix}ann_${b.socket}_${annotations.length + 1}`, kind: (cfg.kind as AnnotationSpec["kind"]) ?? "label", text: String(cfg.text ?? b.socket.toUpperCase()), subtext: typeof cfg.subtext === "string" ? cfg.subtext : undefined, anchor: [...sock.posScene] as Vec3, offset_px: (Array.isArray(cfg.offset_px) ? cfg.offset_px : [0, -32]) as [number, number], param_id: nsId(cfg.param_id as string | undefined), show_when_param: nsId(cfg.show_when_param as string | undefined), show_threshold: typeof cfg.show_threshold === "number" ? cfg.show_threshold : undefined, unit: typeof cfg.unit === "string" ? cfg.unit : undefined, min: typeof cfg.min === "number" ? cfg.min : undefined, max: typeof cfg.max === "number" ? cfg.max : undefined, warn_at: typeof cfg.warn_at === "number" ? cfg.warn_at : undefined, color: typeof cfg.color === "string" ? cfg.color : undefined, ...(typeof cfg.route === "string" ? { route: cfg.route as AnnotationSpec["route"] } : {}), ...(typeof cfg.box_style === "string" ? { box_style: cfg.box_style as AnnotationSpec["box_style"] } : {}), ...(typeof cfg.pulse === "boolean" ? { pulse: cfg.pulse } : {}) });
      } else if (b.kind === "audio_cue") {
        audio_cues.push({ id: `${prefix}${String(cfg.id ?? `aud_${audio_cues.length + 1}`)}`, kind: (cfg.kind as AudioCueSpec["kind"]) ?? "noise_rumble", param_id: nsId(String(cfg.param_id ?? "")) ?? "", min_val: Number(cfg.min_val ?? 0), max_val: Number(cfg.max_val ?? 1), gain: Number(cfg.gain ?? 0.14), freq_hz: typeof cfg.freq_hz === "number" ? cfg.freq_hz : undefined });
      }
    }
  }
  if (emitters.length > 0 && !colliders.some((c) => c.kind === "kill_outside")) colliders.push({ id: "auto_kill_bounds", kind: "kill_outside", center: [0, 0, 0], half_extents: [12, 8, 6], restitution: 0 });
  diags.push({ severity: "info", code: "SIM_MACRO_OK", message: `Compiled ${simInstances.length} sim macro(s): ${params.length} params, ${rules.length} rules, ${emitters.length} emitters.` });
  return { ok: true, params, rules, emitters, colliders, annotations, audio_cues, nodeBindingPatches, diagnostics: diags };
}
