import {readFileSync, writeFileSync} from "node:fs";
import {compileReference, describeGeometry} from "./reference";

const [source, input, destination, ...other] = process.argv.slice(2);
if (!source || Boolean(input) !== Boolean(destination) || other.length)
  throw Error("Usage: npm run paired:reference -- Geometry.uxml [simulation.intent.json NewSimulation.uxml]");
const geometry = readFileSync(source, "utf8");
if (!input) {
  console.log(JSON.stringify(await describeGeometry(geometry), null, 2));
} else {
  const result = await compileReference(geometry, JSON.parse(readFileSync(input, "utf8")));
  writeFileSync(destination, result.xml, {flag:"wx"});
  console.log("Saved", destination, "after verifying", result.macro.operations.length, "operations.");
}
