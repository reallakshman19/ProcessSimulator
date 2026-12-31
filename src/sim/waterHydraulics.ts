import {validateWater} from "../contracts/intentValidators.mjs";

export type WaterInput = {
  mode:"water-hydraulics-v1";
  geometry_sha256:string;
  scenario:"steady"|"normal"|"pump_trip"|"valve_closure"|"draw_off";
  initial_level_m:number|null;
  shutoff_head_m:number;
  pump_s2_m5:number;
  pipe_s2_m5:number;
  valve_s2_m5:number;
  demand_m3_s:number;
};

export function isWaterInput(value:unknown):value is WaterInput {
  return validateWater(value);
}

// TK-101 OD 1600 mm, wall 12 mm. Side inlet crown at 0.53 m.
const area = Math.PI * (1.576 / 2) ** 2;
const dt = 1/32;

function checkLevel(h:number) {
  if (!Number.isFinite(h) || h < .54 || h > 2)
    throw Error("Water level outside submerged model range 0.54–2.00 m");
}

export function solveWater(input:unknown) {
  if (!isWaterInput(input)) throw Error("Invalid water inputs or unsupported geometry");
  const {scenario, shutoff_head_m:H, pump_s2_m5:pump, pipe_s2_m5:pipe,
    valve_s2_m5:valve, demand_m3_s:demand} = input;
  // Full-open equilibrium with a prescribed external withdrawal.
  const equilibrium = H - (pump+pipe+valve)*demand**2;
  const initial = scenario==="steady" ? equilibrium : input.initial_level_m!;
  checkLevel(initial);
  const state = (t:number,h:number) => {
    const on = !(scenario==="pump_trip" && t>=4);
    const opening = scenario==="valve_closure" ? Math.max(0,Math.min(1,4-t)) : 1;
    const outflow = scenario==="draw_off" && t>=4 ? demand*1.5 : demand;
    // Zero reverse flow through the ideal check valve. Avoid division at closure.
    const inflow = on && opening>0
      ? Math.sqrt(Math.max(0,H-h)/(pump+pipe+valve/opening**2)) : 0;
    return {inflow,outflow,opening,head:on ? H-pump*inflow**2 : 0};
  };
  let level=initial, supplied=0, withdrawn=0;
  const rows=[];
  for(let i=0;i<=8/dt;i++){
    const t=i*dt;
    if(i){
      // Explicit midpoint. Sample forcing inside each interval so a step at
      // 4 s never contributes to the volume transferred before 4 s.
      const start=state(t-dt,level);
      const half=level+dt*(start.inflow-start.outflow)/(2*area);
      checkLevel(half);
      const mid=state(t-dt/2,half);
      supplied+=dt*mid.inflow;
      withdrawn+=dt*mid.outflow;
      level+=dt*(mid.inflow-mid.outflow)/area;
      checkLevel(level);
    }
    const rotation=(scenario==="pump_trip"?Math.min(t,4):t)/8;
    rows.push({t,level,rotation,...state(t,level)});
  }
  return {input,rows,equilibrium:equilibrium>=.54 && equilibrium<=2 ? equilibrium : null,
    supplied,withdrawn,residual:area*(level-initial)-(supplied-withdrawn)};
}
