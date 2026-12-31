import schema from "../../contracts/hydraulic_network.schema.json";
import {solveNetwork} from "../sim/hydraulicNetwork";
import type {SceneIr} from "../contracts/ir";

interface Part {
  id:string;
  motion:null|{kind:"prismatic";stroke:number}|{kind:"revolute"};
}
function compile(input:unknown,digest:unknown,parts:Part[]){
  const result=solveNetwork(input);
  const {input:model,rows}=result;
  if(model.geometry_sha256!==digest) throw Error("Network geometry mismatch");
  const byId=new Map(parts.map(p=>[p.id,p.motion]));
  const bindings:{part:string;samples:[number,number][]}[]=[];
  type Row=typeof rows[number];
  function bind(part:string,kind:"prismatic"|"revolute",value:(row:Row)=>number,stroke?:number){
    const motion=byId.get(part);
    if(motion?.kind!==kind || (stroke!==undefined &&
      (motion.kind!=="prismatic" || Math.abs(motion.stroke-stroke)>1e-8)))
      throw Error("Missing or incompatible hydraulic motion or gauge stroke on "+part);
    bindings.push({part,samples:rows.map(r=>[r.time,value(r)])});
  }
  model.tanks.forEach((tank,i)=>bind(tank.level_part,"prismatic",r=>r.level[i]/tank.max_m,tank.max_m));
  model.links.forEach(({pump,valve},j)=>{
    if(pump) bind(pump.rotor,"revolute",r=>Math.min(r.time,pump.trip_s??model.duration_s)/model.duration_s);
    if(valve) bind(valve.stem,"prismatic",r=>r.flows[j].opening);
  });
  return {...result,bindings};
}

function addTelemetry(scene:SceneIr,{input,rows}:ReturnType<typeof compile>){
  function channel(id:string,label:string,unit:string,max:number,
    sample:(r:typeof rows[number])=>number,trip?:number|null){
    scene.params.push({id,label,unit,min:0,max,value:sample(rows[0]),
      provenance:"demo_illustrative",control:"readonly"});
    scene.timeline.tracks.push({id:"track_"+id,target:"param."+id,value_type:"scalar",
      keyframes:rows.map(r=>({t:r.time,v:sample(r),ease:r.time===trip?"step":"linear"}))});
  }
  input.tanks.forEach((t,i)=>channel("level_"+i,t.id+" level","m",t.max_m,r=>r.level[i]));
  input.links.forEach((l,i)=>{
    channel("flow_"+i,l.id+" flow","m³/s",32,r=>r.flows[i].q,l.pump?.trip_s);
    if(l.pump) channel("head_"+i,l.id+" pump head","m",l.pump.shutoff_m,r=>r.flows[i].pumpHead,l.pump.trip_s);
  });
}

export const hydraulicProfile={schema,compile,addTelemetry};
