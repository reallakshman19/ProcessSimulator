// Independent check that the browser macro path agrees with direct file playback.
import { deepStrictEqual } from "node:assert";
import { compileMotionIntent } from "../../src/macros/pairedMotionIntent";
export { describeGeometry } from "../../src/macros/pairedMotionIntent";

export async function compileReference(geometry:string,proposal:unknown) {
  const {xml,macro,scene,pair,rest}=await compileMotionIntent(geometry,proposal);
  deepStrictEqual(scene.nodes,rest.nodes,"Macro changed geometry");
  deepStrictEqual(scene,pair.scene,"Macro replay differs from paired playback");
  return {xml,macro,scene};
}
