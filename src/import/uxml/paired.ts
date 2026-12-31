import type { SceneIr, Vec3 } from "../../contracts/ir";
import { buildPart, geometryVersion, type Mesh } from "../../contracts/shared/mesh.mjs";
import { validateSceneIr } from "../../contracts/validate";
import { escapeXmlAttr, readUxmlDocument } from "./uxmlDocument.mjs";

import {getDomainPack} from "../../packs";
import {hydraulicProfile} from "../../packs/hydraulicProfile";
import type {HydraulicNetwork} from "../../sim/hydraulicNetwork";
import {solveWater, type WaterInput} from "../../sim/waterHydraulics";

export const pairLimit = 64 * 1024 * 1024;
const units = { length:"m", time:"s", upAxis:"Y_UP" };
type Motion = { kind:"prismatic"; axis:Vec3; stroke:number } | {kind:"revolute"; axis:Vec3; pivot:Vec3; sweep_deg:number};
type Part = { id:string; component:string; matrix:number[]; mesh:number; ports:Vec3[]; motion:Motion|null };
type Assembly = { version:string; parts:Part[]; meshes:Omit<Mesh,"matrix">[] };
type Binding = { part:string; samples:[number,number][] };
export type Simulation = { mode:"illustrative"; duration:number; bindings:Binding[] };

function check(ok:unknown, message:string): asserts ok {
  if (!ok) throw Error(message);
}
function vector(v:unknown): v is Vec3 {
  return Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
}
function parse(xml:string) {
  check(new TextEncoder().encode(xml).length<=pairLimit,"UXML exceeds 64 MiB");
  const doc=readUxmlDocument(xml,true);
  for (const [key,value] of Object.entries(units))
    check(doc.units[key]===value,doc.profile+" Units."+key+" must be "+value);
  for (const value of [doc.header.project, doc.header.revision])
    check(typeof value==="string" && value.trim(),doc.profile+" Header.project and revision required");
  return doc;
}
async function reference(xml:string) {
  const bytes=new TextEncoder().encode(xml.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n"));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
}

export async function writeSimulation(geometry:string, data:Simulation|WaterInput|HydraulicNetwork) {
  const doc=parse(geometry);
  check(doc.profile==="UXML-GEOMETRY","Expected Geometry.uxml");
  const header={project:doc.header.project,revision:doc.header.revision,sha256:await reference(geometry)};
  const attr=(v:unknown)=>escapeXmlAttr(JSON.stringify(v));
  return ['<UXML schemaVersion="uxml-simulation-v1" profile="UXML-SIMULATION">',
    '<Header data="'+attr(header)+'"/>','<Units data="'+attr(units)+'"/>',
    '<Adapter data="'+attr(data)+'"/>','</UXML>'].join("\n");
}

export async function loadPair(first:string,second:string) {
  const a=parse(first), b=parse(second);
  check(a.profile!==b.profile,"Select one Geometry and one Simulation UXML");
  const [g,s,source]=a.profile==="UXML-GEOMETRY"?[a,b,first] as const:[b,a,second] as const;
  for (const field of ["project","revision"])
    check(g.header[field]===s.header[field],"Simulation Header."+field+" mismatch");
  check(s.header.sha256===await reference(source),"Simulation Header.sha256 geometry mismatch");
  const assembly=g.adapter as unknown as Assembly;
  const water=s.adapter.mode==="water-hydraulics-v1" ? solveWater(s.adapter) : undefined;
  if(water) check(water.input.geometry_sha256===s.header.sha256,"Water geometry mismatch");
  check(assembly.version===geometryVersion,"Geometry Adapter.version mismatch");
  check(Array.isArray(assembly.parts) && assembly.parts.length && assembly.parts.length<=10000 &&
    Array.isArray(assembly.meshes),"Geometry parts or meshes invalid");
  const usesNetwork=s.adapter.mode==="hydraulic-network-v1";
  if(usesNetwork) check(getDomainPack("process-piping")?.hydraulics===hydraulicProfile,
    "Process Piping hydraulics unavailable");
  const network=usesNetwork ? hydraulicProfile.compile(s.adapter,s.header.sha256,assembly.parts) : undefined;
  const data=network ? {
    mode:network.input.mode,duration:network.input.duration_s,bindings:network.bindings
  } : water ? {
    mode:water.input.mode,duration:8,
    bindings:[
      {part:JSON.stringify(["P-101-ROTOR","rotor"]),samples:water.rows.map(r=>[r.t,r.rotation])},
      {part:JSON.stringify(["FV-101-STEM","stem"]),samples:water.rows.map(r=>[r.t,r.opening])},
      {part:JSON.stringify(["TK-101-LEVEL","level"]),samples:water.rows.map(r=>[r.t,r.level/2])}
    ] as Binding[]
  } : s.adapter as unknown as Simulation;
  check(network || water || data.mode==="illustrative" && Object.keys(data).every(k=>["mode","duration","bindings"].includes(k)),
    "Unsupported Simulation mode or fields");
  check(Number.isFinite(data.duration) && data.duration>0 && Array.isArray(data.bindings),"Invalid Simulation duration or bindings");
  const lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x);
  const ids=new Map<string,number>();
  let remaining=9000000;
  const nodes=assembly.parts.map((p,i):SceneIr["nodes"][number]=>{
    check(typeof p?.id==="string" && p.id && typeof p.component==="string" && p.component &&
      !ids.has(p.id),"Geometry missing or duplicate part ID at "+i);
    ids.set(p.id,i);
    check(Array.isArray(p.ports) && p.ports.every(vector),"Geometry ports invalid on "+p.id);
    if (p.motion!==null) {
      const m=p.motion;
      const axisOk=vector(m?.axis) && Math.abs(Math.hypot(...m.axis)-1)<1e-6;
      // Scene joints use Euler rotation. Only principal axes represent a pure hinge.
      const valid=axisOk && (m.kind==="prismatic"
        ? Number.isFinite(m.stroke) && m.stroke>0 && m.stroke<=1000
        : m.kind==="revolute" && m.axis.filter(v=>v!==0).length===1 &&
          vector(m.pivot) && m.pivot.every(v=>Math.abs(v)<=1e9) &&
          Number.isFinite(m.sweep_deg) && m.sweep_deg>0 && m.sweep_deg<=36000);
      check(valid,"Geometry motion invalid on "+p.id);
    }
    const mesh=assembly.meshes[p.mesh];
    check(Number.isInteger(p.mesh) && Array.isArray(mesh?.positions) && Array.isArray(mesh.indices),
      "Geometry missing mesh on "+p.id);
    remaining-=mesh.positions.length+mesh.indices.length;
    check(remaining>=0,"Geometry exceeds expanded mesh budget");
    const geom={positions:mesh.positions,indices:mesh.indices,matrix:p.matrix};
    const {position,positions}=buildPart(geom);
    positions.forEach((x,j)=>{
      const k=j%3, v=x+position[k];
      lo[k]=Math.min(lo[k],v); hi[k]=Math.max(hi[k],v);
    });
    const pivot=p.motion?.kind==="revolute" ? p.motion.pivot.map((v,k)=>v-position[k]) as Vec3 : undefined;
    return {...(pivot?{pivot}:{}),id:"part_"+i,name:p.component,kind:"shared_mesh",tags:[p.id],geom,position,
      rotation_deg:[0,0,0],scale:[1,1,1],visible:true};
  });
  const target=hi.map((v,k)=>(v+lo[k])/2) as Vec3;
  const radius=Math.max(.1,Math.hypot(...hi.map((v,k)=>v-lo[k])));
  const scene:SceneIr={
    schema_version:"motion-scene-ir-v1",scene_id:"paired_assembly",title:String(g.header.project),
    units:{length:"m",time:"s"},provenance:"DEMO_ILLUSTRATIVE_ONLY",
    ...(network ? {domain_packs:[network.input.pack]} : {}),
    scope_notice:network ? "Uncalibrated directed hydraulic network. Review boundary heads, coefficients and mappings." : water ? "Water hydraulics demo. Assumed curves and external demand. Uncalibrated." : "Illustrative playback of authored mesh motion. No hydraulic calculations.",
    solver:{fixed_dt_s:.016,max_substeps:4,particle_capacity:32,rng_seed:1,duration_s:data.duration,loop:true},
    camera:{target,position:[target[0]+radius,target[1]+radius*.6,target[2]+radius],fov_deg:45,projection:"perspective"},
    cutaway:{enabled:false,axis:"z",offset:0,invert:false},
    nodes,materials:[],params:[],rules:[],joints:[],timeline:{tracks:[]},
    emitters:[],colliders:[],annotations:[],audio_cues:[]
  };
  const bound=new Set<string>();
  for (const binding of data.bindings) {
    const slot=ids.get(binding?.part);
    check(slot!==undefined && !bound.has(binding.part),"Simulation missing or duplicate target "+binding?.part);
    bound.add(binding.part);
    const motion=assembly.parts[slot].motion;
    check(motion,"Simulation cannot move fixed part "+binding.part);
    const id="travel_"+slot;
    scene.params.push({id,label:binding.part,unit:"fraction",value:0,min:0,max:1,provenance:"user_authored",control:"readonly"});
    const joint={id:"joint_"+slot,target_node_id:nodes[slot].id,axis:motion.axis};
    if (motion.kind==="revolute") {
      scene.joints!.push({...joint,kind:"revolute",angle_param:id,multiplier:motion.sweep_deg});
    } else {
      scene.joints!.push({...joint,kind:"prismatic",travel_param:id,multiplier:motion.stroke});
    }
    check(Array.isArray(binding.samples) && binding.samples.length>=2,"Simulation samples missing");
    let previous=-1;
    const keyframes=binding.samples.map((pair,i)=>{
      check(Array.isArray(pair) && pair.length===2 && pair.every(Number.isFinite),"Invalid Simulation sample "+i);
      const [t,v]=pair;
      check((i===0?t===0:t>previous) && t<=data.duration && v>=0 && v<=1,"Simulation time or travel outside range");
      previous=t;
      return {t,v,ease:"linear" as const};
    });
    scene.timeline.tracks.push({id:"track_"+slot,target:"param."+id,value_type:"scalar",keyframes});
  }
  if(network) hydraulicProfile.addTelemetry(scene,network);
  if(water){
    for(const [key,label,unit,max] of [
      ["level","Tank level","m",2],["inflow","Pump flow","m³/s",1],
      ["outflow","Demand","m³/s",1],["head","Pump head","m",10]
    ] as const){
      const id="water_"+key;
      scene.params.push({id,label,unit,value:water.rows[0][key],min:0,max,
        provenance:"demo_illustrative",control:"readonly"});
      scene.timeline.tracks.push({id:"track_"+id,target:"param."+id,value_type:"scalar",
        keyframes:water.rows.map(row=>{
          const discontinuity=row.t===4 && (
            (water.input.scenario==="pump_trip" && (key==="inflow" || key==="head")) ||
            (water.input.scenario==="draw_off" && key==="outflow"));
          return {t:row.t,v:row[key],ease:discontinuity ? "step" as const : "linear" as const};
        })});
    }
  }
  const result=validateSceneIr(scene);
  if (!result.ok) throw Error(result.issues.map(x=>x.path+" "+x.message).join(", "));
  return {scene:result.scene,simulation:data,assembly,water,network};
}
