import {readFileSync,writeFileSync} from "node:fs";
import {compileReference} from "../paired/reference";
import {solveWater} from "../../src/sim/waterHydraulics";
const dir="examples/water-hydraulics/";
const geometry=readFileSync("examples/water-system/Geometry.uxml","utf8");
for(const name of ["steady","normal","pump_trip","valve_closure","draw_off"]){
  const input=JSON.parse(readFileSync(dir+name+".json","utf8"));
  const {xml}=await compileReference(geometry,input);
  const {rows,residual}=solveWater(input);
  console.log(name,rows.at(-1)?.level,residual);
  writeFileSync(dir+name+".uxml",xml);
}
