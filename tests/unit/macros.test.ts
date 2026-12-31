import { describe, expect, it } from "vitest";
import { compileMacroAssembly, evalMathExpr, evalTable1D, EXAMPLE_MACRO_ASSEMBLIES, parseUxmlXml, validateMacroPackJson } from "../../src/macros_test_bridge";

describe("Safe Expression Evaluator & Table1D", () => {
  it("evaluates arithmetic, power, ternary, and math functions deterministically", () => {
    expect(evalMathExpr("2.6 * inlet_flow ^ 2 + 0.35 * dust_loading", { inlet_flow: 1.3, dust_loading: 1.0 })).toBeCloseTo(4.744, 6);
    expect(evalMathExpr("blocked > 0.5 ? 0 : 1.1", { blocked: 1 })).toBe(0);
    expect(evalMathExpr("blocked > 0.5 ? 0 : 1.1", { blocked: 0 })).toBe(1.1);
    expect(evalMathExpr("clamp(sqrt(16) + max(2, 5), 0, 8)", {})).toBe(8);
  });
  it("interpolates table_1d monotonically and clamps ends", () => {
    const pts: [number, number][] = [[0, 10], [1, 86], [1.5, 94.5], [2.5, 97.5]];
    expect(evalTable1D(pts, 1.3)).toBeCloseTo(91.1, 6);
    expect(evalTable1D(pts, -5)).toBe(10);
    expect(evalTable1D(pts, 9)).toBe(97.5);
  });
});

describe("Unified Dual-Macro + Socket Router Compiler", () => {
  it("compiles Pump-to-Drum Skid with socket_routes[], spinning rotor binding, multi-sim namespacing, and valid UXML round-trip", () => {
    const res = compileMacroAssembly(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data, "m");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const rotor = res.scene.nodes.find((n) => n.id === "inst_P_301_rotor_group");
    expect(rotor?.bindings?.spin_param).toBe("sim_p301_speed_ratio");
    expect(rotor?.bindings?.spin_axis).toBe("z");
    const headRule = res.scene.rules.find((r) => r.output_param === "sim_p301_discharge_bar");
    expect(headRule?.expression).toContain("sim_p301_speed_ratio");
    expect(headRule?.expression).toContain("sim_p301_flow_ratio");
    const routeTube = res.scene.nodes.find((n) => n.id === "route_10_P_301_A1_spline");
    expect(routeTube?.kind).toBe("tube");
    expect(routeTube?.bindings?.flow_param).toBe("sim_p301_flow_ratio");
    const parsed = parseUxmlXml(res.uxmlXml);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.graph.pipelines.length).toBe(1);
      expect(parsed.graph.components.some((c) => c.type === "VALVE")).toBe(true);
      expect(parsed.graph.components.some((c) => c.type === "ELBOW")).toBe(true);
      expect(parsed.graph.supports.length).toBe(1);
    }
  });
  it("fails closed on UNKNOWN_GEOM_SOCKET, UNKNOWN_ROUTE_SOCKET, and SIM_RULE_CYCLE", () => {
    const badSock = JSON.parse(JSON.stringify(EXAMPLE_MACRO_ASSEMBLIES.cyclone_dual_macro.data));
    badSock.sim_instances[0].socket_map.inlet = "CYC-101.missing";
    const r1 = compileMacroAssembly(badSock, "m");
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.diagnostics.some((d) => d.code === "UNKNOWN_GEOM_SOCKET")).toBe(true);

    const badRoute = JSON.parse(JSON.stringify(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data));
    badRoute.socket_routes[0].to_socket = "V-101.nope";
    const r2 = compileMacroAssembly(badRoute, "m");
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.diagnostics.some((d) => d.code === "UNKNOWN_ROUTE_SOCKET")).toBe(true);

    const cyc = {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE", title: "Cyc", units: { length: "mm" },
      instances: [{ id: "C1", macro_id: "cyclone.separator@1", inputs: {} }],
      sim_macros: [{ schema_version: "macro-sim-v1", macro_id: "x.cyc@1", title: "C", required_sockets: ["inlet"], controls: [], states: [{ id: "a", label: "A", unit: "u", value: 1, min: 0, max: 10 }, { id: "b", label: "B", unit: "u", value: 1, min: 0, max: 10 }], rules: [{ id: "r1", kind: "expr", output_param: "a", expression: "b + 1" }, { id: "r2", kind: "expr", output_param: "b", expression: "a + 1" }] }],
      sim_instances: [{ id: "s1", macro_id: "x.cyc@1", socket_map: { inlet: "C1.inlet" } }],
    };
    const r3 = compileMacroAssembly(cyc, "m");
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.diagnostics.some((d) => d.code === "SIM_RULE_CYCLE")).toBe(true);
  });
  it("validates single macro-geom-v1 files in validateMacroPackJson", () => {
    const chk = validateMacroPackJson({ schema_version: "macro-geom-v1", macro_id: "custom.x@1", title: "X", inputs_schema: {}, parts: [{ id: "p", op: "box" }], sockets: {} });
    expect(chk.ok).toBe(true);
  });
});
