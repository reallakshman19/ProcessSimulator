import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import golden from "../../examples/paired/golden.json";
import input from "../../examples/paired/simulation.intent.json";
import { compileReference, describeGeometry } from "../../examples/paired/reference";
import { NODE_SLAB_STRIDE } from "../../src/contracts/ir";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";
import { loadPair } from "../../src/import/uxml/paired";
import { compileOrApplyMacroJson } from "../../src/macros/assemblyCompiler";

const read = (name:string) => readFileSync("examples/paired/"+name, "utf8");
const geometry = read("Geometry.uxml");
const stem = '["FV-101","stem"]';

it("retains both original files and exposes only the declared moving part", async () => {
  for (const [name, hash] of Object.entries(golden.sha256))
    expect(createHash("sha256").update(readFileSync("examples/paired/"+name)).digest("hex")).toBe(hash);
  expect(await describeGeometry(geometry)).toEqual({
    geometry_sha256: golden.sha256["Geometry.uxml"],
    units:{ length:"m", time:"s", upAxis:"Y_UP" },
    movable:[{part:stem, kind:"prismatic", axis:golden.motion_axis, stroke_m:golden.stroke_m}]
  });
});

it("replays the narrow motion via real macros and matches independent position targets", async () => {
  const {xml, macro, scene} = await compileReference(geometry, input);
  expect(xml).toBe(read("Simulation.uxml"));
  expect(macro.operations.map(op=>op.op)).toEqual(["upsert_param","upsert_joint","upsert_track"]);
  const twice = compileOrApplyMacroJson(macro, scene);
  expect(twice.ok && twice.scene).toEqual(scene);
  const {assembly} = await loadPair(geometry, xml);
  for (const [key, port] of [['["FV-101",0]',1],['["P1",0]',0]] as const)
    expect(assembly.parts.find(p=>p.id===key)?.ports[port]).toEqual(golden.outlet_and_inlet_m);

  const sim = new TsFallbackEngine(scene);
  const slot = scene.nodes.findIndex(n=>n.tags?.includes(stem));
  expect(slot).toBeGreaterThanOrEqual(0);
  sim.seek(0);
  const rest = sim.copyNodeSlab();
  for (const {time_s, position} of golden.stem_positions_m) {
    sim.seek(time_s);
    const slab = sim.copyNodeSlab();
    position.forEach((v,i)=>expect(slab[slot*NODE_SLAB_STRIDE+12+i]).toBeCloseTo(v,6));
    scene.nodes.forEach((_,i)=>{
      if (i===slot) return;
      const k = i*NODE_SLAB_STRIDE;
      expect(slab.slice(k,k+16)).toEqual(rest.slice(k,k+16));
    });
  }
});

it("halving the command changes the motion and leaves the geometry untouched", async () => {
  const {scene,xml} = await compileReference(geometry, {...input,
    bindings:[{part:stem, samples:[[0,0],[2,.5],[4,0]]}]});
  expect(xml).toBe(read("Simulation.uxml").replace("[2,1]", "[2,0.5]"));
  const sim = new TsFallbackEngine(scene);
  sim.seek(2);
  const slot = scene.nodes.findIndex(n=>n.tags?.includes(stem));
  expect(sim.copyNodeSlab()[slot*NODE_SLAB_STRIDE+13]).toBeCloseTo(.29,6);
});

it("blocks stale, fixed, duplicated, out-of-range and undeclared instructions", async () => {
  const [binding] = input.bindings;
  for (const patch of [
    {geometry_sha256:"0".repeat(64)}, {mode:"engineering"}, {units:"mm"},
    {operations:[{op:"delete_node", id:"part_0"}]}, {bindings:[binding,binding]},
    {bindings:[{...binding, part:'["FV-101",0]'}]}, {bindings:[{...binding, part:"missing"}]},
    {bindings:[{...binding, stroke:10}]}, {bindings:[{...binding, samples:[[0,0],[1,1.1]]}]},
    {bindings:[{...binding, samples:[[0,0],[2,1],[1,0]]}]}, {duration_s:1}
  ]) await expect(compileReference(geometry,{...input,...patch})).rejects.toThrow();
});
