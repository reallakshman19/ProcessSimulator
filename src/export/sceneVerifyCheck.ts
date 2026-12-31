import type { SceneIr } from "../contracts/ir";
import { validateSceneIr } from "../contracts/validate";
import { TsFallbackEngine } from "../sim/tsFallbackEngine";

export interface SceneVerifyCheckItem {
  code: string;
  severity: "pass" | "warn" | "error";
  message: string;
}

export interface SceneVerifyReport {
  ok: boolean;
  checkedDurationS: number;
  scenariosChecked: number;
  bindingsChecked: number;
  checks: SceneVerifyCheckItem[];
}

/** Check the initial frame and every integrated tick. A partial run never passes. */
export function verifySceneForExport(scene: SceneIr): SceneVerifyReport {
  const checks: SceneVerifyCheckItem[] = [];
  const valid = validateSceneIr(scene);
  if (!valid.ok) {
    for (const iss of valid.issues) {
      checks.push({ code: "IR_SCHEMA", severity: "error", message: `${iss.path}: ${iss.message}` });
    }
    return { ok: false, checkedDurationS: 0, scenariosChecked: 0, bindingsChecked: 0, checks };
  }
  checks.push({ code: "IR_SCHEMA_OK", severity: "pass", message: `Schema valid (${scene.nodes.length} nodes, ${scene.params.length} params, ${scene.rules.length} rules).` });

  // 2. Binding integrity audit
  const paramIds = new Set(scene.params.map((p) => p.id));
  const compIds = new Set((scene.sim_network?.compartments ?? []).map((c) => c.id));
  const linkIds = new Set((scene.sim_network?.links ?? []).map((l) => l.id));
  let bindingsChecked = 0;
  let brokenBindings = 0;

  for (const n of scene.nodes) {
    const b = n.bindings;
    if (!b) continue;
    for (const [key, pid] of Object.entries(b)) {
      if (!key.endsWith("_param") || pid === undefined) continue;
      bindingsChecked++;
      if (!paramIds.has(pid)) {
        brokenBindings++;
        checks.push({ code: "BINDING_MISSING_PARAM", severity: "warn", message: `Node '${n.id}' references missing param '${pid}'.` });
      }
    }
    if (b.compartment_id !== undefined) {
      bindingsChecked++;
      if (!compIds.has(b.compartment_id)) {
        brokenBindings++;
        checks.push({ code: "BINDING_MISSING_COMPARTMENT", severity: "warn", message: `Node '${n.id}' references missing compartment '${b.compartment_id}'.` });
      }
    }
    if (b.link_id !== undefined) {
      bindingsChecked++;
      if (!linkIds.has(b.link_id)) {
        brokenBindings++;
        checks.push({ code: "BINDING_MISSING_LINK", severity: "warn", message: `Node '${n.id}' references missing link '${b.link_id}'.` });
      }
    }
  }
  if (brokenBindings > 0) {
    checks.push({ code: "BINDINGS_INVALID", severity: "error", message: "Resolve " + brokenBindings + " broken binding(s) before exporting." });
  } else {
    checks.push({ code: "BINDINGS_OK", severity: "pass", message: `All ${bindingsChecked} node-to-simulation binding(s) resolved cleanly.` });
  }

  const { duration_s: duration, fixed_dt_s: dt } = scene.solver;
  const steps = Math.ceil(duration / dt);
  const scenarios = scene.scenarios ?? [];
  let checkedDurationS = 0, scenariosChecked = 0;

  // Bound synchronous work for untrusted documents without claiming coverage.
  if (steps * (1 + scenarios.length) > 100_000) {
    checks.push({ code: "VERIFY_LIMIT", severity: "error", message: "Verification requires more than 100,000 fixed steps. No loop was verified." });
    return { ok: false, checkedDurationS, scenariosChecked, bindingsChecked, checks };
  }

  const run = (sc?: typeof scenarios[number]) => {
    const label = sc ? "Scenario " + sc.label : "Base loop";
    const fail = (code: string, message: string) => {
      checks.push({ code: sc ? "SCENARIO_FAIL" : code, severity: "error", message: label + " " + message });
      return false;
    };
    try {
      const engine = new TsFallbackEngine(scene);
      for (const [k, v] of Object.entries(sc?.param_overrides ?? {})) engine.setParamOverride(k, v);
      for (let i = 0; i <= steps; i++) {
        const frame = i === 0 ? engine.snapshot() : engine.step(dt);
        if (frame.status !== "OK" || frame.step_index !== i)
          return fail("SIM_HALTED", "halted or missed tick " + i + " (" + frame.status + ").");
        if (!Number.isFinite(frame.sim_time_s)) return fail("SIM_NONFINITE", "has invalid time at tick " + i);
        for (const key of ["params", "network_flows", "network_levels", "network_potentials"] as const) {
          const values = frame[key];
          if (!values) continue;
          for (const id of Object.keys(values)) {
            if (!Number.isFinite(values[id])) return fail("SIM_NONFINITE", "has nonfinite " + key + "." + id + " at tick " + i);
          }
        }
        if (!sc) checkedDurationS = frame.step_index * dt;
      }
      return true;
    } catch (error) {
      return fail("SIM_EXCEPTION", "threw " + String(error));
    }
  };
  if (run()) checks.push({ code: "SIM_LOOP_OK", severity: "pass", message: "Stable for " + checkedDurationS.toFixed(3) + " s (" + steps + " fixed steps)." });
  for (const sc of scenarios) if (run(sc)) scenariosChecked++;
  if (scenariosChecked && scenariosChecked === scenarios.length)
    checks.push({ code: "SCENARIOS_OK", severity: "pass", message: "Verified all " + scenariosChecked + " scenarios for " + steps + " ticks each." });
  return { ok: !checks.some(c => c.severity === "error"), checkedDurationS, scenariosChecked, bindingsChecked, checks };
}
