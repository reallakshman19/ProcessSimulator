import {it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {solveNetwork} from "../../src/sim/hydraulicNetwork";
import {solveWater} from "../../src/sim/waterHydraulics";
import {compileReference} from "../../examples/paired/reference";
import {loadPair,writeSimulation} from "../../src/import/uxml/paired";
import {getDomainPack,registerDomainPack,unregisterDomainPack} from "../../src/packs";

const read=(file:string)=>readFileSync("examples/hydraulic-network/"+file,"utf8");
const twin=()=>JSON.parse(read("Twin.json"));
const geometry=read("Twin.uxml");

it("reproduces the original golden model on the common sample grid",async()=>{
  const model=JSON.parse(read("Golden.json"));
  const water=solveWater(JSON.parse(read("../water-hydraulics/normal.json")));
  solveNetwork(model).rows.forEach((r,i)=>{
    expect(r.level[0]).toBeCloseTo(water.rows[4*i].level,12);
    expect(r.flows[0].q).toBeCloseTo(water.rows[4*i].inflow,12);
  });
  const {xml}=await compileReference(read("../water-system/Geometry.uxml"),model);
  expect(xml).toBe(read("Golden.simulation.uxml"));
});

it("solves coupled steady balances with independently known heads",()=>{
  const model=twin();
  model.analysis="steady";
  model.links.splice(1,1);
  model.links[0].pump.trip_s=null;
  model.tanks[0].initial_m=model.tanks[1].initial_m=null;
  model.tanks[0].demand_m3_s=.02;
  model.tanks[1].demand_m3_s=.01;
  const row=solveNetwork(model).rows[0];
  // Qfeed=.03, HA=4-3000*.03², HB=HA-2500*.01²
  expect(row.level[0]).toBeCloseTo(1.3,6);
  expect(row.level[1]).toBeCloseTo(1.05,6);
  expect(row.flows[0].q).toBeCloseTo(.03,8);
  expect(row.flows[1].q).toBeCloseTo(.01,8);
  model.tanks[1].demand_m3_s=1;
  expect(()=>solveNetwork(model)).toThrow(/steady/);
});

it("conserves both inventories through trip, transfer and closure independent of record order",()=>{
  const m=twin();
  const {rows,volumes,residual}=solveNetwork(m);
  expect(rows[31].flows[0].q).toBeGreaterThan(0);
  expect(rows[32].flows[0].q).toBe(0);
  expect(rows[44].flows[1].opening).toBe(.5);
  expect(rows[48].flows[1].q).toBe(0);
  expect(volumes[2]).toBeGreaterThan(0);
  const last=rows.at(-1)!;
  expect((last.level[0]-1)*Math.PI*.788**2).toBeCloseTo(volumes[0]-volumes[2]-.24,11);
  expect((last.level[1]-.75)*Math.PI*.988**2).toBeCloseTo(volumes[1]+volumes[2]-.16,11);
  expect(Math.max(...residual.map(Math.abs))).toBeLessThan(1e-12);
  m.tanks.reverse();
  m.links.reverse();
  expect(solveNetwork(m).rows.at(-1)!.level.reverse()).toEqual(last.level);
});

it("replays six mapped motions with SI channels on the 24-part export",async()=>{
  const {xml,scene}=await compileReference(geometry,twin());
  expect(xml).toBe(read("Twin.simulation.uxml"));
  expect(scene.nodes).toHaveLength(24);
  expect(scene.joints).toHaveLength(6);
  expect(scene.params.filter(p=>p.unit==="m³/s")).toHaveLength(3);
  expect(scene.domain_packs).toEqual(["process-piping"]);
  expect((await loadPair(xml,geometry)).scene).toEqual(scene);
});

it("rejects invalid connections, duplicate assignments, ranges, incompatible events and units",()=>{
  for(const change of [
    (m:any)=>m.links[0].target="missing",(m:any)=>m.links[0].source="A",
    (m:any)=>m.tanks[1].id="A",(m:any)=>m.links.splice(0,2),
    (m:any)=>m.links[1].pump.rotor=m.links[0].pump.rotor,
    (m:any)=>m.tanks[0].area_m2=Infinity,(m:any)=>m.tanks[0].initial_m=null,
    (m:any)=>m.links[0].pump.trip_s=8,(m:any)=>m.links[0].pipe_s2_m5=-1,
    (m:any)=>m.tanks[0].demand_m3_s=4,(m:any)=>m.links[0].length_mm=10,
    (m:any)=>m.pack="other",(m:any)=>m.bindings=[]
  ]){
    const m=twin(); change(m);
    expect(()=>solveNetwork(m)).toThrow();
  }
});

it("enforces geometry revision, motion kind, gauge stroke and active pack on direct XML load",async()=>{
  for(const change of [
    (m:any)=>m.geometry_sha256="0".repeat(64),
    (m:any)=>m.tanks[1].max_m=2,
    (m:any)=>m.links[0].pump.rotor="unmapped",
    (m:any)=>[m.links[1].valve.stem,m.links[1].pump.rotor]=[m.links[1].pump.rotor,m.links[1].valve.stem]
  ]){
    const m=twin(); change(m);
    await expect(loadPair(geometry,await writeSimulation(geometry,m))).rejects.toThrow(/geometry|hydraulic motion/);
  }
  const pack=getDomainPack("process-piping")!;
  try{
    unregisterDomainPack(pack.id);
    await expect(loadPair(geometry,read("Twin.simulation.uxml"))).rejects.toThrow(/unavailable/);
  } finally {registerDomainPack(pack);}
});
