import {createHash} from "node:crypto";
import {it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {loadPair,writeSimulation} from "../../src/import/uxml/paired";
import {compileReference} from "../../examples/paired/reference";
import {TsFallbackEngine} from "../../src/sim/tsFallbackEngine";
import {NODE_SLAB_STRIDE} from "../../src/contracts/ir";

const read=(name:string)=>readFileSync("examples/water-system/"+name,"utf8");
const geometry=read("Geometry.uxml");
it("pins the downloaded geometry and each reviewed intent and companion",()=>{
  const golden=JSON.parse(read("golden.json"));
  expect(Object.keys(golden.sha256)).toHaveLength(9);
  for(const [file,digest] of Object.entries(golden.sha256)){
    expect(createHash("sha256").update(read(file)).digest("hex"),file).toBe(digest);
  }
  for(const [name,level] of Object.entries(golden.level_at_8s)){
    const intent=JSON.parse(read(name+".intent.json"));
    expect(intent.mode).toBe(golden.mode);
    expect(intent.bindings[2].samples.at(-1)).toEqual([8,level]);
  }
});
it.each([["Normal",.8,1],["PumpTrip",.5,1],["ValveClosure",.45,0],["DrawOff",.1+4*.1+3*(.1-.15),1]] as const)(
  "%s uses identical geometry and preserves the pump pivot",async(name,level,opening)=>{
    const xml=read(name+".uxml");
    const replay=await compileReference(geometry,JSON.parse(read(name+".intent.json")));
    expect(replay.xml).toEqual(xml);
    const {scene,assembly}=await loadPair(geometry,xml);
    const slot=(tag:string)=>assembly.parts.findIndex(p=>p.component===tag)*NODE_SLAB_STRIDE;
    expect(assembly.parts).toHaveLength(12);
    const rotor=slot("P-101-ROTOR"),stem=slot("FV-101-STEM"),marker=slot("TK-101-LEVEL");
    const engine=new TsFallbackEngine(scene);
    engine.seek(0);
    const rest=engine.copyNodeSlab();
    engine.seek(.5);
    const turn=engine.copyNodeSlab();
    expect(turn[rotor]).toBeCloseTo(0,5);
    expect(turn[rotor+2]).toBeCloseTo(-1,5);
    expect(turn[rotor+12]+turn[rotor]*.24-turn[rotor+8]*.03).toBeCloseTo(0,5);
    expect(turn[rotor+14]+turn[rotor+2]*.24-turn[rotor+10]*.03).toBeCloseTo(0,5);
    engine.seek(7);
    const end=engine.copyNodeSlab();
    expect(end[marker+13]).toBeCloseTo(.06+level*2,5);
    expect(end[stem+13]).toBeCloseTo(.59+opening*.15,5);
    assembly.parts.forEach((p,i)=>{
      const k=i*NODE_SLAB_STRIDE;
      if(!p.motion)expect(end.slice(k,k+16)).toEqual(rest.slice(k,k+16));
    });
    engine.seek(4.5);
    expect(engine.copyNodeSlab()[rotor]).toBeCloseTo(name==="PumpTrip"?1:0,5);
  });
it("rejects diagonal Euler axes, missing pivots and excessive sweeps even when rebound",async()=>{
  const intent=JSON.parse(read("Normal.intent.json"));
  const data={mode:intent.mode,duration:intent.duration_s,bindings:intent.bindings};
  for(const bad of [geometry.replace("[0,1,0]","[0.6,0.8,0]"),geometry.replace("pivot","missing"),geometry.replace("sweep_deg&quot;:1440","sweep_deg&quot;:999999")]){
    expect(bad!==geometry).toBe(true);
    await expect(loadPair(bad,await writeSimulation(bad,data))).rejects.toThrow(/motion/);
  }
});
