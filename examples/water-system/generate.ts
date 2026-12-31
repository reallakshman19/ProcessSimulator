import {readFileSync,writeFileSync} from "node:fs";
import {compileReference,describeGeometry} from "../paired/reference";

const folder="examples/water-system/";
const geometry=readFileSync(folder+"Geometry.uxml","utf8");
const {geometry_sha256,movable}=await describeGeometry(geometry);
const id=(tag:string,role:string)=>JSON.stringify([tag,role]);
const rotor=id("P-101-ROTOR","rotor"), stem=id("FV-101-STEM","stem"), level=id("TK-101-LEVEL","level");
if(movable.length!==3)throw Error("Review changed moving parts before generating scenes");

// A normalized illustrative fill rate. No head, pressure or hydraulic predictions.
for(const scenario of ["Normal","ValveClosure","PumpTrip","DrawOff"]){
  const rotation:number[][]=[],opening:number[][]=[],height:number[][]=[];
  let inventory=.1;
  for(let k=0;k<=32;k++){
    const t=k/4;
    const spin=(s:number)=>scenario==="PumpTrip"&&s>=4?0:1;
    const valve=(s:number)=>scenario==="ValveClosure"?Math.max(0,Math.min(1,4-s)):1;
    if(k) {
      const mid=t-.125;
      const draw=scenario==="DrawOff"&&mid>=4?.15:0;
      inventory+=.25*(.1*spin(mid)*valve(mid)-draw);
    }
    rotation.push([t,(scenario==="PumpTrip"?Math.min(t,4):t)/8]);
    opening.push([t,valve(t)]);
    height.push([t,Number(inventory.toFixed(6))]);
  }
  const intent={schema_version:"paired-motion-intent-v1",geometry_sha256,mode:"illustrative",duration_s:8,
    bindings:[{part:rotor,samples:rotation},{part:stem,samples:opening},{part:level,samples:height}]};
  const {xml}=await compileReference(geometry,intent);
  writeFileSync(folder+scenario+".uxml",xml);
  writeFileSync(folder+scenario+".intent.json",JSON.stringify(intent)+"\n");
  console.log(scenario, height.at(-1));
}
