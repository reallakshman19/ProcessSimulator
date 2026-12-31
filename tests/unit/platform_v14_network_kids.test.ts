import { describe, expect, it } from "vitest";
import processNetIr from "../../examples/demo_process_network_pid.scene.json";
import archSimIr from "../../examples/demo_arch_thermal_hvac_smoke.scene.json";
import kidsDamIr from "../../examples/demo_kids_hydro_dam.scene.json";
import kidsVolcanoIr from "../../examples/demo_kids_volcano_cutaway.scene.json";
import {
  compileMacroAssembly,
  EXAMPLE_MACRO_ASSEMBLIES,
  listDomainPacks,
  listRouteStrategies,
  SimNetworkRuntime,
  TsFallbackEngine,
  validateSceneIr,
} from "../../src/macros_test_bridge";

describe("v14 Universal Compartment-Link Flow Network, PID & Kids STEM Platform", () => {
  it("registers all 4 domain packs (with audience filtering) and 5 connector route strategies", () => {
    expect(listDomainPacks().map((p) => p.id)).toEqual(expect.arrayContaining(["process-piping", "architecture", "mechanical", "kids-stem"]));
    expect(listDomainPacks("kids").map((p) => p.id)).toContain("kids-stem");
    expect(listDomainPacks("kids").map((p) => p.id)).not.toContain("process-piping");
    expect(listRouteStrategies()).toEqual(expect.arrayContaining(["pipe", "duct_rect", "structural_member", "wire", "water_channel"]));
  });

  it("conserves inventory and advects upwind thermal scalars across linked compartments", () => {
    const net = new SimNetworkRuntime({
      compartments: [
        { id: "a", capacity: 100, initial_inventory: 80, potential_min: 0, potential_max: 10, scalars: { temp: 80 }, inventory_param: "qa" },
        { id: "b", capacity: 100, initial_inventory: 20, potential_min: 0, potential_max: 10, scalars: { temp: 20 }, inventory_param: "qb", scalar_params: { temp: "tb" } },
      ],
      links: [{ id: "l1", from_compartment: "a", to_compartment: "b", conductance: 5.0, exponent: 1.0 }],
    });
    const params: Record<string, number> = {};
    const limits = new Map<string, [number, number]>();
    for (let i = 0; i < 400; i++) net.step(params, limits, 0.02);
    expect(params.qa + params.qb).toBeCloseTo(100, 4);
    expect(params.qa).toBeCloseTo(50, 0);
    expect(params.tb).toBeGreaterThan(50);
  });

  it("simulates Process Network + PID closed-loop control and blocked-outlet PSV pop", () => {
    const val = validateSceneIr(processNetIr);
    expect(val.ok).toBe(true);
    if (!val.ok) return;
    const eng = new TsFallbackEngine(val.scene);
    for (let i = 0; i < 200; i++) eng.step(0.016);
    const steady = eng.snapshot();
    expect(steady.params.drum_level).toBeGreaterThan(0.35);
    expect(steady.params.drum_level).toBeLessThan(0.75);
    expect(steady.network_flows?.L_INLET).toBeGreaterThan(0);

    // Trigger blocked outlet upset -> drum pressure rises above 8 bar -> PSV pops
    eng.setParamOverride("pump_speed", 1.8);
    eng.setParamOverride("outlet_block", 0.0);
    for (let i = 0; i < 400; i++) eng.step(0.016);
    const upset = eng.snapshot();
    expect(upset.params.drum_pressure).toBeGreaterThan(8.0);
    expect(upset.params.relief_flow).toBeGreaterThan(0.5);
  });

  it("simulates Architectural Thermal/HVAC/Door-Coupled Smoke with the exact same network solver", () => {
    const val = validateSceneIr(archSimIr);
    expect(val.ok).toBe(true);
    if (!val.ok) return;
    const eng = new TsFallbackEngine(val.scene);
    eng.setParamOverride("smoke_source", 9.0);
    eng.setParamOverride("door_angle", 85.0);
    for (let i = 0; i < 250; i++) eng.step(0.016);
    expect(eng.snapshot().params.room2_smoke).toBeGreaterThan(0.4);
    for (let i = 0; i < 100; i++) eng.step(0.016);
    expect(eng.snapshot().params.room2_smoke).toBeGreaterThan(0.5);
  });

  it("validates and simulates Kids Hydroelectric Dam, Cutaway Volcano, and Snap-Kit Hydro Village", () => {
    const vDam = validateSceneIr(kidsDamIr);
    expect(vDam.ok).toBe(true);
    if (vDam.ok) {
      const eng = new TsFallbackEngine(vDam.scene);
      eng.setParamOverride("rain_in", 2.0);
      eng.setParamOverride("gate_open", 0.9);
      for (let i = 0; i < 120; i++) eng.step(0.016);
      expect(eng.snapshot().params.clean_power).toBeGreaterThan(50);
    }

    const vVol = validateSceneIr(kidsVolcanoIr);
    expect(vVol.ok).toBe(true);
    if (vVol.ok) {
      const eng = new TsFallbackEngine(vVol.scene);
      eng.setParamOverride("magma_heat", 2.4);
      for (let i = 0; i < 350; i++) eng.step(0.016);
      expect(eng.snapshot().params.erupt_power).toBeGreaterThan(0.5);
    }

    const village = compileMacroAssembly(EXAMPLE_MACRO_ASSEMBLIES.kids_hydro_village.data, "m");
    expect(village.ok).toBe(true);
    if (village.ok) {
      expect(village.scene.nodes.some((n) => n.id === "wire_PWR_01")).toBe(true);
    }
  });
});
