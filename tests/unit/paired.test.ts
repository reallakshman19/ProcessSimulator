import { readFileSync } from "node:fs";
import { expect,it } from "vitest";
import { loadPair,writeSimulation } from "../../src/import/uxml/paired";
import { readUxmlDocument } from "../../src/import/uxml/uxmlDocument.mjs";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";

const geometry=readFileSync("examples/paired/Geometry.uxml","utf8");
const simulation=readFileSync("examples/paired/Simulation.uxml","utf8");
it("reads the editor output in either order and rewrites only the motion file",async()=>{
  const pair=await loadPair(geometry,simulation);
  expect(await writeSimulation(geometry,pair.simulation)).toBe(simulation);
  expect((await loadPair(simulation,"\uFEFF"+geometry)).scene).toEqual(pair.scene);
  expect(pair.assembly.parts[0].ports[1]).toEqual(pair.assembly.parts[2].ports[0]);
  expect(()=>readUxmlDocument(geometry)).toThrow();
  for (const [i,p] of pair.assembly.parts.entries()){
    expect(pair.scene.nodes[i].geom).toEqual({...pair.assembly.meshes[p.mesh],matrix:p.matrix});
  }
});
it("moves the offset stem by 40 mm in one second without moving either fixed part",async()=>{
  const {scene}=await loadPair(geometry,simulation);
  const engine=new TsFallbackEngine(scene);
  engine.step(.016);
  const start=engine.copyNodeSlab();
  for(let i=0;i<62;i++) engine.step(.016);
  const end=engine.copyNodeSlab();
  expect(end[33]-start[33]).toBeCloseTo(.03968,4);
  expect(end[32]).toBeCloseTo(1.22);
  expect(end.slice(0,20)).toEqual(start.slice(0,20));
  expect(end.slice(40)).toEqual(start.slice(40));
});
it("rejects mismatched pairs before scene loading",async()=>{
  await expect(loadPair(geometry,geometry)).rejects.toThrow(/one Geometry/);
  await expect(loadPair(geometry+" ",simulation)).rejects.toThrow(/sha256/);
  await expect(loadPair(geometry,simulation.replace("Y_UP","Z_UP"))).rejects.toThrow(/upAxis/);
  await expect(loadPair(geometry,simulation.replace("simulation-v1","simulation-v2"))).rejects.toThrow(/schema/);
  await expect(loadPair(geometry,simulation.replace("[2,1]","[2,2]"))).rejects.toThrow(/range/);
  await expect(loadPair(geometry,simulation.replace("stem","lost"))).rejects.toThrow(/target/);
  await expect(loadPair(geometry,simulation.slice(0,-1))).rejects.toThrow();
});
