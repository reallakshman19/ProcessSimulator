import {validateNetwork} from "../contracts/intentValidators.mjs";

interface Tank {
  id:string; base_m:number; area_m2:number; min_m:number; max_m:number;
  initial_m:number|null; demand_m3_s:number; level_part:string;
}
interface Link {
  id:string; source:string; target:string; pipe_s2_m5:number;
  pump:null|{rotor:string; shutoff_m:number; curve_s2_m5:number; trip_s:number|null};
  valve:null|{stem:string; loss_s2_m5:number; opening:number; close_start_s:number|null};
}
export interface HydraulicNetwork {
  mode:"hydraulic-network-v1"; pack:"process-piping"; geometry_sha256:string;
  analysis:"steady"|"dynamic"; duration_s:number;
  boundaries:{id:string;head_m:number}[]; tanks:Tank[]; links:Link[];
}

export function isNetwork(input:unknown):input is HydraulicNetwork {
  return validateNetwork(input);
}

function check(ok:unknown,message:string):asserts ok {
  if(!ok) throw Error(message);
}

export function solveNetwork(input:unknown){
  check(isNetwork(input),"Invalid hydraulic network. Check SI fields, pack and schema.");
  const {tanks,links,boundaries,duration_s:duration}=input;
  const steady=input.analysis==="steady";
  const nodes=[...tanks,...boundaries];
  const ids=new Set([...nodes,...links].map(n=>n.id));
  check(ids.size===nodes.length+links.length,"Duplicate hydraulic ID");
  const targets=new Set<string>();
  function bind(id:string){
    check(!targets.has(id),"Duplicate hydraulic target "+id);
    targets.add(id);
  }
  for(const tank of tanks){
    check(tank.min_m<tank.max_m && (tank.initial_m===null)===steady,
      "Invalid bounds or initial level on "+tank.id);
    bind(tank.level_part);
  }
  const n=tanks.length;
  const edges=links.map(link=>{
    const a=nodes.findIndex(x=>x.id===link.source), b=nodes.findIndex(x=>x.id===link.target);
    check(a>=0 && b>=0 && a!==b && Math.min(a,b)<n,"Invalid hydraulic endpoints on "+link.id);
    for(const event of [link.pump?.trip_s,link.valve?.close_start_s])
      check(event==null || (!steady && event<duration),"Invalid event on "+link.id);
    if(link.pump) bind(link.pump.rotor);
    if(link.valve) bind(link.valve.stem);
    return {a,b,...link};
  });
  // Every tank must be in a component with a prescribed head.
  function connected(active:boolean[]){
    const reached=new Set(boundaries.map((_,i)=>i+n));
    for(let k=0;k<n;k++) edges.forEach(({a,b},j)=>{
      if(active[j] && (reached.has(a)||reached.has(b))){ reached.add(a); reached.add(b); }
    });
    return reached.size===nodes.length;
  }
  check(connected(edges.map(()=>true)) && nodes.every((_,i)=>edges.some(e=>e.a===i||e.b===i)),
    "Disconnected hydraulic network");

  function state(level:number[],time:number){
    const head=tanks.map((t,i)=>t.base_m+level[i]).concat(boundaries.map(x=>x.head_m));
    const net=tanks.map(t=>-t.demand_m3_s);
    const flows=edges.map(({a,b,pump,valve,pipe_s2_m5})=>{
      const running=pump?.trip_s==null || time<pump.trip_s;
      const ramp=valve?.close_start_s==null ? 1 : Math.max(0,Math.min(1,valve.close_start_s+1-time));
      const opening=(valve?.opening??1)*ramp;
      const available=head[a]-head[b]+(pump?.shutoff_m??0);
      // Directed pipes have ideal check valves. A tripped pump isolates its branch.
      const q=!running || !opening || available<=0 ? 0 :
        Math.sqrt(available/(pipe_s2_m5+(pump?.curve_s2_m5??0)+(valve?.loss_s2_m5??0)/opening**2));
      if(a<n) net[a]-=q;
      if(b<n) net[b]+=q;
      const pumpHead=running ? (pump?.shutoff_m??0)-(pump?.curve_s2_m5??0)*q*q : 0;
      return {q,opening,pumpHead};
    });
    return {time,level,net,flows};
  }
  function bounds(level:number[]){
    level.forEach((h,i)=>check(h>=tanks[i].min_m && h<=tanks[i].max_m,
      "Hydraulic level outside declared limits on "+tanks[i].id));
  }
  function equilibrium(){
    // Each local net inflow is nonincreasing in that tank's head.
    const level=tanks.map(t=>(t.min_m+t.max_m)/2);
    for(let pass=0;pass<80;pass++){
      tanks.forEach((tank,i)=>{
        let lo=tank.min_m,hi=tank.max_m;
        for(let k=0;k<48;k++){
          level[i]=(lo+hi)/2;
          if(state(level,0).net[i]>0) lo=level[i]; else hi=level[i];
        }
      });
      const r=state(level,0);
      if(r.net.every(v=>Math.abs(v)<1e-9) && connected(r.flows.map(f=>f.q>0))) return level;
    }
    throw Error("No converged, anchored steady solution within tank limits");
  }
  const initial=steady ? equilibrium() : tanks.map(t=>t.initial_m!);
  bounds(initial);
  const rows=[state(initial,0)];
  const volumes=links.map(()=>0);
  // At most 481 output samples. Align all integer events with integration boundaries.
  const steps=steady ? 1 : duration*8;
  let level=initial;
  function integrate(start:number[],time:number,count:number,record:boolean){
    let h=start;
    const dt=1/(8*count);
    for(let k=0;k<count;k++){
      const t=time+k*dt;
      const first=state(h,t);
      const half=h.map((x,i)=>x+first.net[i]*dt/(2*tanks[i].area_m2));
      bounds(half);
      const mid=state(half,t+dt/2);
      if(record) mid.flows.forEach((f,j)=>volumes[j]+=dt*f.q);
      h=h.map((x,i)=>x+mid.net[i]*dt/tanks[i].area_m2);
      bounds(h);
    }
    return h;
  }
  for(let k=1;k<=steps;k++){
    const time=k*duration/steps;
    if(steady) rows[0].flows.forEach((f,j)=>volumes[j]=duration*f.q);
    else {
      const coarse=integrate(level,time-.125,2,false);
      level=integrate(level,time-.125,4,true);
      check(level.every((v,i)=>Math.abs(coarse[i]-v)<=1e-6),"Hydraulic step refinement failed");
    }
    rows.push(state(level,time));
  }
  check(rows.every(row=>row.flows.every(f=>f.pumpHead>=0)),"Pump outside positive head curve");
  const residual=tanks.map((tank,i)=>{
    const transport=edges.reduce((sum,e,j)=>sum+volumes[j]*((e.b===i?1:0)-(e.a===i?1:0)),0);
    return (level[i]-initial[i])*tank.area_m2+tank.demand_m3_s*duration-transport;
  });
  check(residual.every(x=>Math.abs(x)<1e-7),"Hydraulic volume balance failed");
  return {input,rows,volumes,residual};
}
