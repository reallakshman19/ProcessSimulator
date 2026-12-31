import type { SceneIr } from "../../contracts/ir";
import type { UxmlAdapterGraph, UxmlComponentBinding } from "./types";

import { toUxmlXml } from "./uxmlDocument.mjs";
export { escapeXmlAttr, toUxmlXml } from "./uxmlDocument.mjs";

/**
 * Losslessly serializes any CutawayMotionStudio `SceneIr` (plus optional preserved CEG topology
 * & embedded UniversalPack extensions) into a complete `UXML-STUDIO-FULL` (`uxml-scene-v2`) document.
 */
export function sceneIrToUxml(
  scene: SceneIr,
  opts: {
    preservedTopology?: Partial<UxmlAdapterGraph>;
    componentBindings?: UxmlComponentBinding[];
    packExtensions?: Record<string, unknown>;
  } = {},
): string {
  const prev = opts.preservedTopology;
  const graph: UxmlAdapterGraph = {
    schemaVersion: "uxml-scene-v2",
    profile: "UXML-STUDIO-FULL",
    header: {
      ...(prev?.header ?? {}),
      sceneId: scene.scene_id,
      title: scene.title,
      description: scene.description ?? "",
      provenance: scene.provenance,
      scopeNotice: scene.scope_notice,
      domainPacks: scene.domain_packs ?? [],
      exportedAt: new Date().toISOString(),
    },
    units: {
      coordinates: prev?.units?.coordinates ?? scene.units.length.toUpperCase(),
      bore: prev?.units?.bore ?? "MM",
      // Coordinates describe preserved CAD records. Length describes authored Studio nodes.
      length: scene.units.length.toUpperCase(),
      pressure: prev?.units?.pressure ?? "bar",
      temperature: prev?.units?.temperature ?? "C",
      rotation: prev?.units?.rotation ?? "DEGREES",
      time: scene.units.time,
      upAxis: prev?.units?.upAxis ?? "Y_UP",
    },
    adapter: {
      ...(prev?.adapter ?? {}),
      name: "cutaway-motion-studio",
      studioVersion: "0.21.0",
    },
    sources: prev?.sources ?? [],
    mappings: prev?.mappings ?? [],
    pipelines: prev?.pipelines ?? [],
    components: prev?.components ?? [],
    anchors: prev?.anchors ?? [],
    ports: prev?.ports ?? [],
    segments: prev?.segments ?? [],
    supports: prev?.supports ?? [],
    topologyHints: prev?.topologyHints ?? [],
    rayEvidence: prev?.rayEvidence ?? [],
    lossContract: prev?.lossContract ?? [],
    diagnostics: prev?.diagnostics ?? [],
    solver: scene.solver,
    camera: scene.camera,
    cutaway: scene.cutaway,
    lighting: scene.lighting,
    materials: scene.materials,
    importedAssets: scene.imported_assets ?? [],
    sceneNodes: scene.nodes,
    componentBindings: opts.componentBindings ?? [],
    params: scene.params,
    rules: scene.rules,
    joints: scene.joints ?? [],
    simCompartments: scene.sim_network?.compartments ?? [],
    simLinks: scene.sim_network?.links ?? [],
    scenarios: scene.scenarios ?? [],
    emitters: scene.emitters,
    colliders: scene.colliders,
    annotations: scene.annotations,
    audioCues: scene.audio_cues,
    storyboard: scene.storyboard ?? [],
    timelineTracks: scene.timeline.tracks,
    macroAssembly: scene.macro_assembly,
    packExtensions: opts.packExtensions,
  };
  return toUxmlXml(graph);
}
