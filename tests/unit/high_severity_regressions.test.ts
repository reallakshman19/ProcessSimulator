import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import pid from "../../examples/demo_process_network_pid.scene.json";
import hx from "../../examples/demo_hx_thermal_exchange_sun.scene.json";
import type { SceneIr } from "../../src/contracts/ir";
import { validateSceneIr } from "../../src/contracts/validate";
import { SimNetworkRuntime } from "../../src/sim/simNetwork";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";
import { createOfflinePlayback } from "../../src/sim/offlinePlayback";
import { acknowledgePresentation, waitForPresentation } from "../../src/runtime/framePresentation";
import { verifySceneForExport } from "../../src/export/sceneVerifyCheck";
import { evalMathExpr, validateMathExpr } from "../../src/macros/exprEval";
import { importUxml, parseUxmlXml, sceneIrToUxml } from "../../src/import";
import { clearAutosaveSnapshot, saveAutosaveSnapshot, loadAutosaveSnapshot } from "../../src/state/autosaveStore";
import { useStudioStore } from "../../src/state/store";

const sample = readFileSync("examples/sample_assets/wt01_multi_entity_sample.uxml", "utf8");
const scene = () => structuredClone(pid) as SceneIr;
const get = useStudioStore.getState;
const importXml = (xml: string, explicitUnitOverride?: "ft") =>
  importUxml("test.uxml", new TextEncoder().encode(xml).buffer, { targetSceneUnit: "m", explicitUnitOverride });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Release regression cases", () => {
  it.each([[1, 0, 0, 0], [0, 1, 1, 1]])("limits shared transfers at inventory %s", (a,b,c,expected) => {
    const net = new SimNetworkRuntime({
      compartments: [a,b,c].map((q,i) => ({id: "abc"[i], capacity: 1, initial_inventory: q})),
      links: [
        {id:"ab", from_compartment:"a", to_compartment:"b", conductance:1000},
        {id:"ca", from_compartment:"c", to_compartment:"a", conductance:1000},
      ],
    });
    net.step({}, new Map(), .016);
    const levels = net.snapshotMaps().levels;
    expect(levels.a).toBeCloseTo(expected, 12);
    expect(levels.b).toBeCloseTo(.5, 12);
    expect(levels.c).toBeCloseTo(.5, 12);
    expect(levels.a + levels.b + levels.c).toBeCloseTo(a+b+c, 12);
  });

  it("integrates offline state from zero at fractional frame intervals", () => {
    const s = scene(), offline = createOfflinePlayback(s), live = new TsFallbackEngine(s);
    for (let i=0; i<250; i++) live.step(.016);
    for (let i=0; i<120; i++) offline.advanceTo(i/30);
    const at4 = offline.advanceTo(4);
    expect(at4.step_index).toBe(250);
    expect(at4.params).toEqual(live.snapshot().params);
    expect(at4.params.drum_temp).toBeGreaterThan(42);
    expect(offline.advanceTo(4).params).toEqual(at4.params);
    expect(() => offline.advanceTo(1)).toThrow();
  });

  it("requires presentation of the exact requested frame and supports abort", async () => {
    const a = new AbortController(), frame = new TsFallbackEngine(scene()).snapshot();
    const done = vi.fn(), pending = waitForPresentation(frame, a.signal).then(done);
    acknowledgePresentation({ ...frame });
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    acknowledgePresentation(frame);
    await pending;
    const abort = waitForPresentation(frame, a.signal);
    a.abort();
    await expect(abort).rejects.toThrow(/cancelled/);
  });

  it("checks the entire 30 s and every scenario in fixed steps", () => {
    const s = scene(), step = vi.spyOn(TsFallbackEngine.prototype, "step");
    const report = verifySceneForExport(s);
    expect(report.ok).toBe(true);
    expect(report.checkedDurationS).toBe(30);
    expect(step).toHaveBeenCalledTimes(1875 * (1 + s.scenarios!.length));
    s.solver.duration_s = 1e6;
    expect(verifySceneForExport(s)).toMatchObject({ok:false, checkedDurationS:0});
  }, 20000);

  it.each(["status","network_levels","network_potentials","network_flows","params"])("rejects transient bad %s", key => {
    const s = scene();
    s.scenarios = [];
    const frame = new TsFallbackEngine(s).snapshot();
    vi.spyOn(TsFallbackEngine.prototype, "step").mockReturnValueOnce({
      ...frame, step_index:1, [key]: key === "status" ? "HALTED_INVALID" : { bad: NaN },
    });
    const report = verifySceneForExport(s);
    expect(report.ok).toBe(false);
    expect(report.checks.some(c => c.code === (key === "status" ? "SIM_HALTED" : "SIM_NONFINITE"))).toBe(true);
  });

  it("keeps CAD coordinates separate from authored units and requires full-scene units", async () => {
    const parsed = parseUxmlXml(sample);
    if (!parsed.ok) throw new Error("Fixture did not parse");
    const s = scene(), xml = sceneIrToUxml(s, { preservedTopology: parsed.graph });
    const loaded = await importXml(xml);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.diagnostics));
    expect(loaded.subtree.preservedTopology?.units.coordinates).toBe("MM");
    expect(loaded.subtree.fullScene?.units).toEqual(s.units);
    expect(loaded.subtree.nodes).toEqual(s.nodes);
    const bare = xml.replace(/<Units[^>]*>/, "");
    expect(await importXml(bare)).toMatchObject({ok:false, needsUnitOverride:true});
    expect(await importXml(bare, "ft")).toMatchObject({ok:true, asset:{source_unit:"ft", unit_source:"user_override"}, subtree:{fullScene:{units:{length:"ft"}}}});
  });

  it("rejects malformed required sections, child records, dimensions, rules and inventory without throwing", () => {
    const s = scene();
    for (const key of ["provenance","units","timeline","nodes","params","rules","emitters","materials","camera","cutaway"]) {
      expect(validateSceneIr({...s,[key]:undefined}).ok).toBe(false);
    }
    for (const bad of [
      {rules:[null]}, {rules:[{...s.rules[0],kind:"when_then"}]}, {joints:[null]},
      {timeline:{tracks:[null]}}, {sim_network:{compartments:[{id:"A",capacity:1}],links:[]}},
      {nodes:[{...s.nodes[0],kind:"box",geom:{size:[-1,1,1]}}]},
      {nodes:[{...s.nodes[0],kind:"box",geom:{width:-1}}]},
      {units:{length:"parsec",time:"s"}},
    ]) expect(validateSceneIr({...s,...bad}).ok).toBe(false);
    expect(get().loadSceneObject({...s,timeline:undefined})).toBe(false);
  });

  it("uses checked clamp bounds and JS rounding, including negative ties", () => {
    expect(validateMathExpr("clamp(2,5,1)").ok).toBe(false);
    expect(() => evalMathExpr("clamp(2,lower,1)", {lower:5})).toThrow(/bounds/);
    expect(evalMathExpr("round(-1.5)", {})).toBe(-1);
    expect(evalMathExpr("round(-1.6)", {})).toBe(-2);
  });

  it("reports quota failure and prefers the fresh in-memory scene even at equal timestamps", async () => {
    let old: string | null = null;
    const shell = "quota-test";
    vi.stubGlobal("localStorage", {
      getItem: () => old,
      setItem: (_: string, value:string) => { if (old) throw new Error("quota"); old = value; },
      removeItem: () => {old = null;},
    });
    vi.spyOn(Date.prototype, "toISOString").mockReturnValue("2026-12-01T00:00:00.000Z");
    expect(await saveAutosaveSnapshot(scene(),shell)).toBe(true);
    expect(await saveAutosaveSnapshot(hx as SceneIr,shell)).toBe(false);
    expect((await loadAutosaveSnapshot(shell))?.scene.scene_id).toBe(hx.scene_id);
    old = "{";
    expect((await loadAutosaveSnapshot(shell))?.scene.scene_id).toBe(hx.scene_id);
    await clearAutosaveSnapshot(shell);
  });

  it("preserves networks, scenarios and camera through attach, full load and undo/redo", async () => {
    const base = scene(), sub = await importXml(sample), full = await importXml(sceneIrToUxml(hx as SceneIr));
    if (!sub.ok || !full.ok) throw new Error("Import failed");
    expect(get().loadSceneObject(base)).toBe(true);
    const cam = {position:[1,2,3],target:[0,0,0]} as const;
    expect(get().registerImportedSubtree(sub.asset,sub.subtree,false,{position:[...cam.position],target:[...cam.target]})).toBeTruthy();
    const attached = get().scene!;
    expect(attached.sim_network?.links).toEqual([...base.sim_network!.links,...sub.subtree.sim_network!.links]);
    expect(attached.scenarios).toEqual([...base.scenarios!,...sub.subtree.scenarios!]);
    expect(attached.camera.position).toEqual(cam.position);
    expect(get().registerImportedSubtree(sub.asset,sub.subtree)).toBeNull();
    expect(get().scene).toBe(attached);
    get().undo();
    expect(get().scene).toEqual(base);
    expect(base.nodes.some(n => n.id === get().selectedNodeId)).toBe(true);
    get().redo();
    expect(get().registerImportedSubtree(full.asset,full.subtree,true)).toBeTruthy();
    expect(get().scene?.scene_id).toBe(hx.scene_id);
    get().undo();
    expect(get().scene).toEqual(attached);
  });
});
