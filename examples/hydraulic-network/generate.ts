import {readFileSync,writeFileSync} from "node:fs";
import {compileReference} from "../paired/reference";
import {solveNetwork} from "../../src/sim/hydraulicNetwork";
const dir="examples/hydraulic-network/";
for(const name of ["Golden","Twin"]){
  const geometry=readFileSync(dir+(name==="Golden"?"../water-system/Geometry.uxml":"Twin.uxml"),"utf8");
  const input=JSON.parse(readFileSync(dir+name+".json","utf8"));
  const {xml}=await compileReference(geometry,input);
  const {rows,residual,volumes}=solveNetwork(input);
  console.log(name,rows.at(-1)?.level,residual,volumes);
  writeFileSync(dir+name+".simulation.uxml",xml);
}
