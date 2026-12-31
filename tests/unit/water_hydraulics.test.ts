import {readFileSync} from "node:fs";
import {it,expect} from "vitest";
import {solveWater} from "../../src/sim/waterHydraulics";
import {compileReference} from "../../examples/paired/reference";
import {loadPair,writeSimulation} from "../../src/import/uxml/paired";

const read=(name:string)=>readFileSync("examples/water-hydraulics/"+name,"utf8");
const geometry=read("../water-system/Geometry.uxml");
const normal=JSON.parse(read("normal.json"));
const area=Math.PI*.788**2;

it("balances head and inventory at the full-open operating point",()=>{
  const result=solveWater(JSON.parse(read("steady.json")));
  for(const r of result.rows){
    expect(r.level).toBeCloseTo(1.3,12);
    expect(r.inflow).toBeCloseTo(.03,12);
    expect(r.head).toBeCloseTo(3.1,12);
  }
});

it("agrees with the separated analytic time integral for constant demand",()=>{
  const q0=Math.sqrt(.001);
  const {rows}=solveWater(normal);
  for(const {level,t} of rows){
    const q=Math.sqrt((4-level)/3000);
    const elapsed=6000*area*(q0-q+.03*Math.log((q0-.03)/(q-.03)));
    expect(elapsed).toBeCloseTo(t,6);
  }
});

it("aligns demand and shutdown with the event and transfers no reverse flow",()=>{
  const run=(scenario:string)=>solveWater({...normal,scenario}).rows;
  const trip=run("pump_trip"), valve=run("valve_closure"), draw=run("draw_off");
  expect(trip[128].level).toEqual(run("normal")[128].level);
  expect(trip[127].inflow).toBeGreaterThan(0);
  expect(trip[128].head).toBe(0);
  expect(trip.at(-1)!.rotation).toBe(.5);
  expect(valve[112].opening).toBe(.5);
  expect(valve[128].head).toBe(4);
  for(const rows of [trip,valve]){
    expect(rows[128].inflow).toBe(0);
    expect(rows[128].level-rows[256].level).toBeCloseTo(.12/area,12);
  }
  expect(draw[127].outflow).toBe(.03);
  expect(draw[128].outflow).toBe(.045);
  expect(solveWater({...normal,shutoff_head_m:.5}).supplied).toBe(0);
});

it.each(["steady","normal","pump_trip","valve_closure","draw_off"])("%s replay and SI telemetry",async name=>{
  const {xml}=await compileReference(geometry,JSON.parse(read(name+".json")));
  expect(xml).toBe(read(name+".uxml"));
  const {water,scene}=await loadPair(xml,geometry);
  expect(Math.abs(water!.residual)).toBeLessThan(1e-12);
  expect(scene.timeline.tracks).toHaveLength(7);
  expect(scene.params.find(p=>p.id==="water_inflow")?.unit).toBe("m³/s");
  expect(scene.timeline.tracks.find(t=>t.target==="param.water_level")?.keyframes.at(-1)?.v)
    .toEqual(water!.rows.at(-1)!.level);
});

it("rejects bad units, unsafe excursions, forged bindings and changed geometry",async()=>{
  for(const change of [{initial_level_m:NaN},{pipe_s2_m5:-1},{valve_s2_m5:Infinity},
    {scenario:"steady"},{scenario:"steady",initial_level_m:null,demand_m3_s:.001},
    {scenario:"pump_trip",initial_level_m:.55},{demand_l_s:30},{bindings:[]},
    {initial_level_m:2,shutoff_head_m:9},{geometry_sha256:"0".repeat(64)}]){
    expect(()=>solveWater({...normal,...change})).toThrow();
  }
  const changed=geometry+"\n";
  await expect(loadPair(changed,await writeSimulation(changed,normal))).rejects.toThrow(/geometry mismatch/);
});
