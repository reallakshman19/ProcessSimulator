import { afterEach, expect, it, vi } from "vitest";
import pid from "../../examples/demo_process_network_pid.scene.json";
import vessel from "../../examples/demo_vessel_relief_cutaway.scene.json";
import foundation from "../../public/packs/universal-foundation.cmspack.json";
import type { SceneIr } from "../../src/contracts/ir";
import { compileOrApplyMacroJson as compile, applySingleMacroOperation, EXAMPLE_MACRO_ASSEMBLIES,
  validateUniversalPackV1, TsFallbackEngine, verifySceneForExport, importDxf } from "../../src/macros_test_bridge";
import { validateMathExpr } from "../../src/macros/exprEval";
import { CanvasVideoRecorder } from "../../src/export/canvasRecorder";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const scene = () => structuredClone(pid) as SceneIr;
const ops = (operations: unknown[]) => ({ schema_version: "macro-operations-v1", operations });

it("dispatches V2 directly and applies wrapped Stage 2 edits through UXML", () => {
  const model = { schema_version: "macro-assembly-v2", title: "Pump", units: {length:"mm"},
    instances: [{ id: "P-101", macro_id: "pump.centrifugal@1", pos_mm: [0,0,0] }] };
  expect(compile(model, null).ok).toBe(true);
  const out = compile({model, operations: [{op:"set_camera",patch:{fov_deg:45}},
    {op:"upsert_param",param:{...pid.params[0],id:"test_speed"}}]}, null);
  if (!out.ok) throw Error(JSON.stringify(out.diagnostics));
  expect(out.scene.camera.fov_deg).toBe(45);
  expect(out.uxmlXml).toContain("test_speed");
  expect(out.scene.macro_assembly?.schema_version).toBe("macro-assembly-v2");
});

it("fails unknown operations and missing instances atomically and coalesces parameter updates", () => {
  const initial = compile(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data,null);
  if (!initial.ok) throw Error("Stage 1 failed");
  const before = structuredClone(initial.scene);
  for (const op of [{op:"bogus"}, null, {op:"patch_macro_instance",kind:"geom",id:"missing"}]) {
    expect(compile(ops([{op:"set_camera",patch:{fov_deg:55}},op]), initial.scene).ok).toBe(false);
    expect(initial.scene).toEqual(before);
    expect(applySingleMacroOperation(initial.scene, op as never).ok).toBe(false);
  }
  const edit = ops([{op:"upsert_param",param:pid.params[0]}]);
  const once = compile(edit, initial.scene);
  if (!once.ok) throw Error(JSON.stringify(once.diagnostics));
  const twice = compile(edit, once.scene);
  expect(twice.ok && twice.scene).toEqual(once.scene);
});

it("rejects excessive recursive expression work before parsing", () => {
  for (const x of ["(".repeat(25)+"1"+")".repeat(25), "-".repeat(200)+"1","(".repeat(6000)]) {
    expect(validateMathExpr(x)).toMatchObject({ok:false,error:expect.stringContaining("limit")});
  }
});

it("shares one spawn budget across emitters and discards excess demand", () => {
  const s = structuredClone(vessel) as SceneIr;
  s.solver.particle_capacity = 3;
  const emitter = {...s.emitters[0], rate_param:undefined, rate_per_s:62500};
  s.emitters = [emitter,{...emitter,id:"second"}];
  const engine = new TsFallbackEngine(s);
  const calls = vi.spyOn((engine as any).rng,"range");
  expect(engine.step(.016).particle_active_count).toBe(3);
  expect(calls.mock.calls.length).toBeLessThanOrEqual(21);
  expect(calls.mock.calls.length).toBeGreaterThan(0);
});

it("rejects malformed geometry parts and dangling references in packs", () => {
  for (const part of [null,{id:"x",op:"invalid"},{id:"x",op:"box",parent:"missing"},{id:"x",op:"box",pos:[1]}]) {
    const pack = structuredClone(foundation);
    (pack.geom_macros[0].parts as unknown[])[0] = part;
    expect(validateUniversalPackV1(pack).ok).toBe(false);
  }
});

it("holds the manual PID output until cleared", () => {
  const e = new TsFallbackEngine(scene());
  e.setParamOverride("lic_valve_op",0);
  for (let i=0;i<100;i++) expect(e.step(.016).params.lic_valve_op).toBe(0);
  e.clearParamOverride("lic_valve_op");
  expect(e.step(.016).params.lic_valve_op).toBeGreaterThan(0);
});

it("blocks verified exports with missing parameters, compartments and links", () => {
  const s = scene();
  s.nodes[0].bindings = {opacity_param:"bogus",link_id:"bad",compartment_id:"missing"};
  const report = verifySceneForExport(s);
  expect(report.ok).toBe(false);
  expect(report.checks.map(c=>c.code)).toEqual(expect.arrayContaining([
    "BINDING_MISSING_PARAM","BINDING_MISSING_COMPARTMENT","BINDING_MISSING_LINK","BINDINGS_INVALID"]));
});

it("rotates raw DXF lines and faces into Y-up coordinates before bounds", async () => {
  const xml = "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n30\n0\n11\n1\n21\n2\n31\n3\n0\n3DFACE\n10\n1\n20\n2\n30\n3\n11\n1\n21\n1\n31\n2\n12\n0\n22\n0\n32\n0\n0\nENDSEC\n0\nEOF\n";
  const r = await importDxf("axis.dxf",new TextEncoder().encode(xml).buffer,{targetSceneUnit:"m"});
  if (!r.ok || !r.geometry) throw Error("DXF failed");
  expect([...r.geometry.lines.slice(3,6)]).toEqual([1,3,-2]);
  expect([...r.geometry.positions.slice(0,3)]).toEqual([1,3,-2]);
  expect(r.geometry.bboxMin[2]).toBe(-2);
});

it("rejects an empty final MediaRecorder event and releases capture state", async () => {
  vi.stubGlobal("cancelAnimationFrame",vi.fn());
  const recorder = new CanvasVideoRecorder();
  Object.assign(recorder,{recorder:{state:"recording",stop(this:any){this.onstop();}}});
  await expect(recorder.stop()).rejects.toThrow(/no media data/);
  expect(recorder.isRecording).toBe(false);
});
