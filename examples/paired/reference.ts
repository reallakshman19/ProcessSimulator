// Offline golden fixture. The browser and the legacy AI chat do not import this file.
import { deepStrictEqual } from "node:assert";
import Ajv2020 from "ajv/dist/2020.js";
import schema from "../../contracts/paired_motion_intent.schema.json";
import { loadPair, writeSimulation, type Simulation } from "../../src/import/uxml/paired";
import { readUxmlDocument } from "../../src/import/uxml/uxmlDocument.mjs";
import { compileOrApplyMacroJson } from "../../src/macros/assemblyCompiler";
import type { MacroPatchOperation } from "../../src/macros/operations";

type Proposal = Pick<Simulation, "mode" | "bindings"> & {
  schema_version: "paired-motion-intent-v1";
  geometry_sha256: string;
  duration_s: number;
};

const validate = new Ajv2020({ strict: true }).compile<Proposal>(schema);

export async function describeGeometry(geometry: string) {
  const empty = await writeSimulation(geometry, {mode:"illustrative", duration:4, bindings:[]});
  const {assembly} = await loadPair(geometry, empty);
  const {header, units} = readUxmlDocument(empty, true);
  return {
    geometry_sha256: header.sha256, units,
    movable: assembly.parts.filter(p => p.motion).map(p => ({
      part: p.id, kind: p.motion!.kind, axis: p.motion!.axis, stroke_m: p.motion!.stroke
    }))
  };
}

export async function compileReference(geometry: string, proposal: unknown) {
  if (!validate(proposal)) throw Error("Invalid motion intent: " + JSON.stringify(validate.errors));
  const {mode, duration_s:duration, bindings, geometry_sha256} = proposal;
  const empty = await writeSimulation(geometry, {mode, duration, bindings:[]});
  if (readUxmlDocument(empty, true).header.sha256 !== geometry_sha256)
    throw Error("Stale geometry reference. Request a new proposal.");

  // Validate all source IDs, ranges and permissions using the actual paired reader.
  // No result is published until the macro replay agrees with the paired file.
  const xml = await writeSimulation(geometry, {mode, duration, bindings});
  const {scene} = await loadPair(geometry, xml);
  const {scene:rest} = await loadPair(geometry, empty);
  const operations: MacroPatchOperation[] = [
    ...scene.params.map(param => ({op:"upsert_param" as const, param})),
    ...(scene.joints ?? []).map(joint => ({op:"upsert_joint" as const, joint})),
    ...scene.timeline.tracks.map(track => ({op:"upsert_track" as const, track}))
  ];
  const macro = {schema_version:"macro-operations-v1", operations};
  const replay = compileOrApplyMacroJson(macro, rest);
  if (!replay.ok) throw Error(JSON.stringify(replay.diagnostics));
  deepStrictEqual(replay.scene.nodes, rest.nodes, "Macro changed geometry");
  deepStrictEqual(replay.scene, scene, "Macro replay differs from paired playback");
  return {xml, macro, scene: replay.scene};
}
