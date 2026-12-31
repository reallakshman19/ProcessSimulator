import type {
  MaterialSpec,
  NodeSpec,
  ParamSpec,
  RuleSpec,
  SimCompartmentSpec,
  SimFlowLinkSpec,
  SimNetworkSpec,
  SimScenarioSpec,
} from "../contracts/ir";
import type { UxmlSubtreePayload } from "./uxml/types";

export interface ArchAutoZoneResult {
  materials: MaterialSpec[];
  nodes: NodeSpec[];
  params: ParamSpec[];
  rules: RuleSpec[];
  sim_network: SimNetworkSpec;
  scenarios: SimScenarioSpec[];
  zoneCount: number;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Synthesizes interactive Thermal & HVAC compartments, heat_transfer envelope/solar links,
 * PID setpoint control, and translucent 3D thermal heatmap volumes directly from any imported BIM/DXF/IFC subtree.
 */
export function synthesizeArchThermalZones(sub: UxmlSubtreePayload): ArchAutoZoneResult {
  let minX = -3, maxX = 3, minY = 0, maxY = 3.2, minZ = -2.5, maxZ = 2.5;
  const pts = sub.nodes.filter((n) => n.kind !== "group").map((n) => n.position);
  if (pts.length > 0) {
    minX = Math.min(...pts.map((p) => p[0])) - 0.5;
    maxX = Math.max(...pts.map((p) => p[0])) + 0.5;
    minY = Math.min(...pts.map((p) => p[1]));
    maxY = Math.max(...pts.map((p) => p[1])) + 2.8;
    minZ = Math.min(...pts.map((p) => p[2])) - 0.5;
    maxZ = Math.max(...pts.map((p) => p[2])) + 0.5;
  }

  const spanX = Math.max(2.5, maxX - minX);
  const spanY = Math.max(2.4, maxY - minY);
  const spanZ = Math.max(2.5, maxZ - minZ);
  const storeyCount = Math.max(1, Math.min(3, Math.round(spanY / 3.4)));
  const hEach = r3(spanY / storeyCount);
  const cx = r3((minX + maxX) * 0.5);
  const cz = r3((minZ + maxZ) * 0.5);

  const materials: MaterialSpec[] = [
    { id: "arch_zone_heat", preset: "glass", color: "#38bdf8", metalness: 0.05, roughness: 0.35, opacity: 0.24 },
  ];
  const nodes: NodeSpec[] = [];
  const params: ParamSpec[] = [
    { id: "zone_sp_temp", label: "HVAC Thermostat Setpoint", unit: "°C", value: 22.0, min: 16.0, max: 30.0, step: 0.5, provenance: "demo_illustrative", control: "slider" },
    { id: "hvac_cool_cmd", label: "HVAC Chiller Command", unit: "x", value: 0.45, min: 0.0, max: 1.0, provenance: "demo_illustrative", control: "readonly" },
    { id: "solar_heat_kw", label: "Solar Envelope Gain", unit: "kW", value: 4.5, min: 0.0, max: 18.0, provenance: "demo_illustrative", control: "readonly" },
  ];
  const rules: RuleSpec[] = [
    { id: "r_arch_solar", kind: "expr", output_param: "solar_heat_kw", expression: "clamp(14 * sun_factor, 0, 18)" },
  ];

  const compartments: SimCompartmentSpec[] = [
    {
      id: "ambient_outside",
      label: "Outside Ambient Air",
      capacity: 1000,
      initial_inventory: 1000,
      is_boundary: true,
      scalars: { temp: 31.0 },
    },
    {
      id: "hvac_chilled",
      label: "HVAC Supply Plenum",
      capacity: 200,
      initial_inventory: 200,
      is_boundary: true,
      scalars: { temp: 12.0 },
    },
  ];
  const links: SimFlowLinkSpec[] = [];

  for (let zi = 0; zi < storeyCount; zi++) {
    const cid = `zone_L${zi + 1}`;
    const tPid = `${cid}_temp`;
    const initTemp = 23 + zi * 1.4;
    params.push({
      id: tPid,
      label: `Level ${zi + 1} Zone Temp`,
      unit: "°C",
      value: initTemp,
      min: 12,
      max: 42,
      provenance: "demo_illustrative",
      control: "readonly",
    });
    compartments.push({
      id: cid,
      label: `Thermal Zone L${zi + 1}`,
      capacity: 90,
      initial_inventory: 65,
      potential_min: 0,
      potential_max: 10,
      scalars: { temp: initTemp },
      scalar_source_params: { temp: "solar_heat_kw" },
      scalar_params: { temp: tPid },
    });
    links.push(
      {
        id: `L_ENV_${zi + 1}`,
        label: `L${zi + 1} Facade Conduction`,
        kind: "heat_transfer",
        exchange_scalar: "temp",
        from_compartment: "ambient_outside",
        to_compartment: cid,
        conductance: 1.6,
        exponent: 1.0,
      },
      {
        id: `L_HVAC_${zi + 1}`,
        label: `L${zi + 1} HVAC Cooling Coil`,
        kind: "heat_transfer",
        exchange_scalar: "temp",
        from_compartment: cid,
        to_compartment: "hvac_chilled",
        conductance: 3.4,
        exponent: 1.0,
        opening_param: "hvac_cool_cmd",
      },
    );

    const cy = r3(minY + hEach * (zi + 0.5));
    nodes.push({
      id: `node_${cid}_vol`,
      parent_id: sub.rootGroupId,
      name: `Thermal Zone L${zi + 1} Heatmap`,
      kind: "box",
      material_id: "arch_zone_heat",
      position: [cx, cy, cz],
      rotation_deg: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      tags: ["layer:thermal_zone", `level:${zi + 1}`],
      geom: { width: r3(spanX * 0.88), height: r3(hEach * 0.78), depth: r3(spanZ * 0.88) },
      bindings: {
        compartment_id: cid,
        field_param: tPid,
        field_colormap: "thermal",
        field_min: 16,
        field_max: 34,
        field_strength: 0.78,
      },
    });
  }

  rules.push({
    id: "r_arch_thermostat",
    kind: "pid",
    input_param: "zone_L1_temp",
    setpoint_param: "zone_sp_temp",
    output_param: "hvac_cool_cmd",
    kp: 0.25,
    ki: 0.06,
    kd: 0.01,
    bias: 0.35,
    out_min: 0.05,
    out_max: 1.0,
    reverse_acting: true,
  });

  const scenarios: SimScenarioSpec[] = [
    { id: "arch_noon_peak", label: "Noon Solar Peak", icon: "☀️", param_overrides: { zone_sp_temp: 22.0 }, sun_elevation_deg: 76 },
    { id: "arch_eco_setback", label: "Night Setback", icon: "🌙", param_overrides: { zone_sp_temp: 26.0 }, sun_elevation_deg: 8 },
  ];

  return {
    materials,
    nodes,
    params,
    rules,
    sim_network: { compartments, links },
    scenarios,
    zoneCount: storeyCount,
  };
}
