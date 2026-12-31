import {isNetwork} from "../sim/hydraulicNetwork";
import {isWaterInput} from "../sim/waterHydraulics";
import {validateMotionIntent} from "../contracts/intentValidators.mjs";
import { loadPair, writeSimulation, type Simulation } from "../import/uxml/paired";
import { readUxmlDocument } from "../import/uxml/uxmlDocument.mjs";
import { compileOrApplyMacroJson } from "../macros/assemblyCompiler";
import type { MacroPatchOperation } from "../macros/operations";

type Proposal = Pick<Simulation, "mode" | "bindings"> & {
  schema_version: "paired-motion-intent-v1";
  geometry_sha256: string;
  duration_s: number;
};

function isProposal(value:unknown): value is Proposal {
  return validateMotionIntent(value);
}

export async function describeGeometry(geometry: string) {
  const empty = await writeSimulation(geometry, {mode:"illustrative", duration:4, bindings:[]});
  const {assembly} = await loadPair(geometry, empty);
  return motionSummary(empty,assembly);
}

export function motionSummary(companion:string,assembly:Awaited<ReturnType<typeof loadPair>>["assembly"]) {
  const {header, units} = readUxmlDocument(companion, true);
  return {
    geometry_sha256: header.sha256, units,
    movable: assembly.parts.filter(p => p.motion).map(p => ({
      part: p.id, kind: p.motion!.kind, axis: p.motion!.axis, ...(p.motion!.kind==="prismatic" ? {stroke_m:p.motion!.stroke} : {sweep_deg:p.motion!.sweep_deg,pivot_m:p.motion!.pivot})
    }))
  };
}

export async function compileMotionIntent(geometry: string, proposal: unknown) {
  if (isNetwork(proposal)) {
    const empty=await writeSimulation(geometry,{mode:"illustrative",duration:proposal.duration_s,bindings:[]});
    return replayPair(geometry,empty,await writeSimulation(geometry,proposal));
  }
  if ((proposal as {mode?:unknown}|null)?.mode==="hydraulic-network-v1")
    throw Error("Invalid hydraulic network. Check the Process Piping schema and SI fields.");
  if (isWaterInput(proposal)) {
    const empty=await writeSimulation(geometry,{mode:"illustrative",duration:8,bindings:[]});
    return replayPair(geometry,empty,await writeSimulation(geometry,proposal));
  }
  if (!isProposal(proposal)) throw Error("Invalid motion intent: " + JSON.stringify(validateMotionIntent.errors));
  const {mode, duration_s:duration, bindings, geometry_sha256} = proposal;
  const empty = await writeSimulation(geometry, {mode, duration, bindings:[]});
  if (readUxmlDocument(empty, true).header.sha256 !== geometry_sha256)
    throw Error("Stale geometry reference. Request a new proposal.");

  // Validate all source IDs, ranges and permissions using the actual paired reader.
  // These operations never accept raw scene mutations or node IDs from the caller.
  const xml = await writeSimulation(geometry, {mode, duration, bindings});
  return replayPair(geometry,empty,xml);
}

async function replayPair(geometry:string,empty:string,xml:string) {
  const pair = await loadPair(geometry, xml);
  const {scene} = pair;
  const {scene:rest} = await loadPair(geometry, empty);
  if(pair.water || pair.network) rest.scope_notice=scene.scope_notice;
  if(pair.network) rest.domain_packs=scene.domain_packs;
  const operations: MacroPatchOperation[] = [
    ...scene.params.map(param => ({op:"upsert_param" as const, param})),
    ...(scene.joints ?? []).map(joint => ({op:"upsert_joint" as const, joint})),
    ...scene.timeline.tracks.map(track => ({op:"upsert_track" as const, track}))
  ];
  const macro = {schema_version:"macro-operations-v1", operations};
  const replay = compileOrApplyMacroJson(macro, rest);
  if (!replay.ok) throw Error(JSON.stringify(replay.diagnostics));
  const motion = (s: typeof scene) => JSON.stringify([s.params,s.joints,s.timeline]);
  if (motion(replay.scene)!==motion(scene)) throw Error("Macro replay differs from paired motion");
  return {xml, macro, pair, rest, scene:replay.scene};
}
