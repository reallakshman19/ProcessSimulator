import type {
  ParamSpec, RuleSpec, SimCompartmentSpec, SimFlowLinkSpec, SimNetworkSpec, SimScenarioSpec,
} from "../../contracts/ir";
import type { UxmlAdapterGraph, UxmlComponentBinding } from "./types";

export interface UxmlAutoSimResult {
  params: ParamSpec[];
  rules: RuleSpec[];
  sim_network: SimNetworkSpec;
  scenarios: SimScenarioSpec[];
  componentBindings: UxmlComponentBinding[];
  lineCount: number;
  valveCount: number;
}

const cleanKey = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "LINE";

function readNumAttr(raw: Record<string, unknown>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = raw[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

/**
 * Inspects a CEG `uxml-topology-v1` piping network (`WT01_C2.uxml` etc.) and automatically
 * synthesizes a runnable effort-flow + thermal heat-loss simulation:
 *  - Groups components by `pipelineRef` (e.g. WT01-A 250 C, WT01-B1 180 C, WT01-B2 120 C).
 *  - Reads `TEMPERATURE-1`, `PRESSURE-1` (kPa -> bar), and `INSULATION-THICKNESS` (controls ambient heat_transfer).
 *  - Binds every imported `VALVE` to a live throttle slider & handwheel spin binding.
 *  - Emits `<ComponentBindings>` wiring live 3D thermal heatmaps (`field_param`) to every pipeline's pipes.
 */
export function synthesizeUxmlPipingSim(graph: UxmlAdapterGraph): UxmlAutoSimResult | null {
  if (!graph.components.length) return null;
  const hasPiping = graph.components.some((c) => {
    const t = String(c.normalizedType || c.type || "").toUpperCase();
    return !["SHAPE", "STEEL-MEMBER", "PLACED-OBJECT", "DERIVED-SOLID", "CABLE-TRAY", "CABLE_TRAY"].includes(t);
  });
  if (!hasPiping) return null;

  interface LineInfo {
    ref: string;
    slug: string;
    tempC: number;
    pressureBar: number;
    insulMm: number;
    fluid: string;
    valves: { id: string; label: string }[];
  }

  const lineMap = new Map<string, LineInfo>();
  const pUnit = String(graph.units?.pressure ?? "kPa").toLowerCase();
  const toBar = (p: number) => (pUnit.includes("kpa") ? p / 100 : pUnit.includes("mpa") ? p * 10 : pUnit.includes("psi") ? p * 0.06895 : p);

  for (const c of graph.components) {
    const ref = c.pipelineRef || "MAIN";
    const raw = (c.rawAttributes ?? {}) as Record<string, unknown>;
    const temp = readNumAttr(raw, "TEMPERATURE-1", "temperature1C");
    const pres = readNumAttr(raw, "PRESSURE-1", "pressure1KPa");
    const insul = readNumAttr(raw, "INSULATION-THICKNESS", "insulationThickness");
    const fluid = typeof raw.FLUID === "string" && raw.FLUID.trim() ? raw.FLUID.trim() : "Water";

    let info = lineMap.get(ref);
    if (!info) {
      info = {
        ref,
        slug: cleanKey(ref),
        tempC: temp ?? 85,
        pressureBar: pres !== null ? toBar(pres) : 10,
        insulMm: insul ?? 0,
        fluid,
        valves: [],
      };
      lineMap.set(ref, info);
    } else {
      if (temp !== null && info.tempC === 85) info.tempC = temp;
      if (pres !== null && info.pressureBar === 10) info.pressureBar = toBar(pres);
      if (insul !== null && info.insulMm === 0) info.insulMm = insul;
    }

    const typ = String(c.normalizedType || c.type || "").toUpperCase();
    if (typ.includes("VALVE") || typ === "VALV") {
      info.valves.push({ id: c.id, label: c.name && c.name.length < 24 ? c.name : `Valve (${ref})` });
    }
  }

  const lines = Array.from(lineMap.values());
  if (!lines.length) return null;

  // Sort hottest/primary header first so branches pull downstream from the main header
  lines.sort((a, b) => b.tempC - a.tempC);
  const mainLine = lines[0];
  const maxTemp = Math.max(100, ...lines.map((l) => l.tempC)) + 30;
  const maxBar = Math.max(15, ...lines.map((l) => l.pressureBar)) * 1.4;

  const params: ParamSpec[] = [
    { id: "ux_feed_head", label: `${mainLine.ref} Feed Pressure`, unit: "bar", value: Math.round(mainLine.pressureBar * 10) / 10, min: 1, max: Math.round(maxBar), step: 0.5, provenance: "external_reference", control: "slider" },
    { id: "ux_insul_health", label: "Insulation Integrity", unit: "x", value: 1.0, min: 0.1, max: 1.0, step: 0.05, provenance: "external_reference", control: "slider" },
  ];
  const rules: RuleSpec[] = [];
  const compartments: SimCompartmentSpec[] = [
    { id: "ux_feed_src", label: `${mainLine.ref} Supply (${mainLine.fluid})`, capacity: 150, initial_inventory: 120, potential_min: 0, potential_max: maxBar, is_boundary: true, scalars: { temp: mainLine.tempC } },
    { id: "ux_ambient", label: "Plant Ambient (21 C)", capacity: 150, initial_inventory: 75, potential_min: 0, potential_max: 1, is_boundary: true, scalars: { temp: 21.0 } },
    { id: "ux_sink", label: "Downstream Process Sink", capacity: 150, initial_inventory: 15, potential_min: 0, potential_max: maxBar, is_boundary: true, scalars: { temp: 40.0 } },
  ];
  const links: SimFlowLinkSpec[] = [];
  const componentBindings: UxmlComponentBinding[] = [];

  // Register sliders for any valves found in the UXML
  const valveParams: { compId: string; paramId: string; lineSlug: string }[] = [];
  let vIdx = 1;
  for (const ln of lines) {
    for (const v of ln.valves) {
      const pid = `ux_valve_${vIdx++}_open`;
      params.push({ id: pid, label: `${ln.ref} Gate Valve #${vIdx - 1}`, unit: "x", value: 1.0, min: 0.0, max: 1.0, step: 0.05, provenance: "external_reference", control: "slider" });
      valveParams.push({ compId: v.id, paramId: pid, lineSlug: ln.slug });
    }
  }

  // Create one compartment + ambient heat_transfer + flow links per pipelineRef
  lines.forEach((ln, idx) => {
    const cid = `line_${ln.slug}`;
    const tempPid = `ux_${ln.slug}_temp`;
    const presPid = `ux_${ln.slug}_bar`;
    const flowPid = `ux_${ln.slug}_flow`;

    params.push(
      { id: tempPid, label: `${ln.ref} Temp`, unit: "C", value: ln.tempC, min: 15, max: maxTemp, provenance: "external_reference", control: "readonly" },
      { id: presPid, label: `${ln.ref} Pressure`, unit: "bar", value: ln.pressureBar, min: 0, max: maxBar, provenance: "external_reference", control: "readonly" },
      { id: flowPid, label: `${ln.ref} Flow`, unit: "u/s", value: 0, min: -40, max: 40, provenance: "external_reference", control: "readonly" },
    );

    const initFrac = Math.max(0.15, Math.min(0.85, ln.pressureBar / maxBar));
    compartments.push({
      id: cid,
      label: `${ln.ref} (${ln.fluid})`,
      capacity: 80,
      initial_inventory: Math.round(80 * initFrac * 10) / 10,
      potential_min: 0,
      potential_max: maxBar,
      potential_param: presPid,
      scalars: { temp: ln.tempC },
      scalar_params: { temp: tempPid },
    });

    const lineValve = valveParams.find((vp) => vp.lineSlug === ln.slug);
    const inLinkId = `L_IN_${ln.slug}`;
    if (idx === 0) {
      links.push({
        id: inLinkId,
        label: `${ln.ref} Header Feed`,
        from_compartment: "ux_feed_src",
        to_compartment: cid,
        conductance: 4.5,
        opening_param: lineValve?.paramId,
        boost_param: "ux_feed_head",
        boost_gain: 0.4,
        one_way: true,
        flow_param: flowPid,
      });
    } else {
      links.push({
        id: inLinkId,
        label: `${mainLine.ref} -> ${ln.ref} Branch`,
        from_compartment: `line_${mainLine.slug}`,
        to_compartment: cid,
        conductance: 3.4,
        opening_param: lineValve?.paramId,
        delay_s: 0.35,
        one_way: true,
        flow_param: flowPid,
      });
    }

    // Discharge to downstream sink
    links.push({
      id: `L_OUT_${ln.slug}`,
      label: `${ln.ref} Outlet`,
      from_compartment: cid,
      to_compartment: "ux_sink",
      conductance: idx === 0 ? 2.4 : 2.8,
      one_way: true,
    });

    // Ambient thermal heat loss (reduced by insulation thickness)
    const lossU = ln.insulMm >= 40 ? 0.35 : ln.insulMm > 0 ? 0.75 : 1.8;
    links.push({
      id: `L_HX_AMB_${ln.slug}`,
      label: `${ln.ref} Ambient Heat Loss`,
      kind: "heat_transfer",
      exchange_scalar: "temp",
      from_compartment: cid,
      to_compartment: "ux_ambient",
      conductance: lossU,
    });

    // Bind live thermal heatmap & flow direction to every node on this pipelineRef
    componentBindings.push({
      targetKind: "pipelineRef",
      targetId: ln.ref,
      bindings: {
        compartment_id: cid,
        link_id: inLinkId,
        field_param: tempPid,
        field_colormap: "thermal",
        field_min: 20,
        field_max: Math.max(150, mainLine.tempC + 10),
        field_strength: 0.62,
      },
    });
  });

  // Bind each valve handwheel to rotate with its opening slider
  for (const vp of valveParams) {
    componentBindings.push({
      targetKind: "componentId",
      targetId: vp.compId,
      bindings: {
        rotate_param: vp.paramId,
        rotate_axis: "y",
        rotate_scale_deg: 360,
      },
    });
  }

  const firstValvePid = valveParams[0]?.paramId;
  const scenarios: SimScenarioSpec[] = [
    {
      id: "ux_design_ops",
      label: "Design Operating Case",
      icon: "✅",
      description: `${mainLine.ref} @ ${mainLine.tempC} C, ${mainLine.pressureBar.toFixed(1)} bar`,
      param_overrides: { ux_feed_head: Math.round(mainLine.pressureBar * 10) / 10, ...(firstValvePid ? { [firstValvePid]: 1.0 } : {}) },
    },
    ...(firstValvePid ? [{
      id: "ux_valve_shut",
      label: "Isolate Main Gate Valve!",
      icon: "🚨",
      description: "Closes the imported flanged gate valve -> downstream flow stalls & lines cool.",
      param_overrides: { [firstValvePid]: 0.0 },
    }] : []),
    {
      id: "ux_low_head",
      label: "Low Feed Pressure",
      icon: "📉",
      param_overrides: { ux_feed_head: Math.max(2, Math.round(mainLine.pressureBar * 0.35)) },
    },
  ];

  return {
    params,
    rules,
    sim_network: { compartments, links },
    scenarios,
    componentBindings,
    lineCount: lines.length,
    valveCount: valveParams.length,
  };
}
