import type { UxmlTopologyDigest } from "../import/uxml/uxmlDigest";
import { buildMacroChatToUxmlPrompt } from "./chatPromptBuilder";
import type { MacroGeomDef } from "./geom/types";
import type { MacroSimDef } from "./sim/types";

/**
 * Builds a Vision-AI prompt to attach alongside an uploaded P&ID, isometric, mechanical sketch,
 * or floorplan image so the AI emits compact `macro-assembly-v2` JSON that CutawayMotionStudio
 * compiles into a full renderable & simulatable `UXML-STUDIO-FULL` (.uxml) file.
 */
export function buildImageToMacroPrompt(opts: {
  userNotes: string;
  imageName?: string;
  customGeomMacros?: MacroGeomDef[];
  customSimMacros?: MacroSimDef[];
}): string {
  const visionDirective = [
    `IMAGE-TO-3D SIMULATION TASK${opts.imageName ? ` (Attached image: "${opts.imageName}")` : ""}:`,
    `Inspect the attached engineering drawing, P&ID, isometric, photo, or sketch carefully:`,
    `1. Identify every major equipment unit, vessel, pump, valve, heat exchanger, building zone, or mechanism visible.`,
    `2. Map each identified unit to the closest matching "macro_id" from the LIVE GEOMETRY MACRO CATALOG below.`,
    `3. Preserve the spatial layout using "place": { "relative_to": "...", "offset_mm": [dx, dy, dz] } or "pos_mm".`,
    `4. Connect all visible lines, ducts, shafts, or wires via "socket_routes" using exact catalog socket names.`,
    `5. Add realistic "pid_loops" (if any controller/sensor is shown) and 2-3 interactive "scenarios" (normal + fault/upset) plus "animation_hints": { "cutaway_axis": "z", "storyboard_preset": "explainer_3shot", "duration_s": 16 } for MP4 video export.`,
    `User notes: ${opts.userNotes.trim() || "Reconstruct this diagram as an interactive cutaway 3D simulation ready for MP4 tour export."}`,
  ].join("\n");

  return buildMacroChatToUxmlPrompt({
    userRequest: visionDirective,
    customGeomMacros: opts.customGeomMacros,
    customSimMacros: opts.customSimMacros,
  });
}

/**
 * Builds a grounded prompt from a compact `UxmlTopologyDigest` (~2 KB) so an AI designs ONLY the
 * live simulation, bindings, scenarios, and camera storyboard (`uxml-sim-overlay-v1` JSON), which
 * merges losslessly onto the user's untouched CAD UXML geometry.
 */
export function buildUxmlOverlayPrompt(digest: UxmlTopologyDigest, userGoal: string): string {
  return [
    `You are a simulation & 3D explainer director for CutawayMotionStudio.`,
    `The user uploaded an exact CAD UXML piping/topology file. Its exact millimeter geometry is preserved untouched.`,
    `Return ONLY valid JSON with "schema_version": "uxml-sim-overlay-v1" (NO markdown prose, NO raw XML).`,
    ``,
    `SCHEMA RULES (uxml-sim-overlay-v1):`,
    `- Root: { "schema_version": "uxml-sim-overlay-v1", "title": string, "description": string, "duration_s": 18, "lighting": { "preset": "daylight", "sun_azimuth_deg": 45, "sun_elevation_deg": 52, "crease_edges": true, "shadows": true }, "cutaway": { "enabled": true, "mode": "plane", "axis": "z", "offset": 0.15 }, "params": [...], "rules": [...], "sim_compartments": [...], "sim_links": [...], "component_bindings": [...], "scenarios": [...], "storyboard": [...] }`,
    `- params[]: { "id": string, "label": string, "unit": string, "value": number, "min": number, "max": number, "step": number, "provenance": "external_reference", "control": "slider"|"toggle"|"readonly" }`,
    `- sim_compartments[]: { "id": string, "label": string, "capacity": number, "initial_inventory": number, "potential_min": 0, "potential_max": 25, "is_boundary": boolean, "scalars": { "temp": number }, "scalar_params": { "temp": "<readonly param id>" } }`,
    `- sim_links[]: { "id": string, "label": string, "kind": "flow"|"heat_transfer", "exchange_scalar": "temp", "from_compartment": string, "to_compartment": string, "conductance": number, "opening_param": "<optional valve slider>", "boost_param": "<optional feed slider>", "one_way": true }`,
    `- component_bindings[]: bind live heatmaps & animations to EXACT pipelineRef or componentId from the digest below:`,
    `  { "targetKind": "pipelineRef"|"componentId", "targetId": "<EXACT id from digest>", "bindings": { "compartment_id": string, "link_id": string, "field_param": "<temp param>", "field_colormap": "thermal", "field_min": 20, "field_max": 260, "field_strength": 0.7 } }`,
    `- For any VALVE in interactiveComponents, add a slider param (0..1) wired to a link's "opening_param" and a component_binding with "rotate_param", "rotate_axis": "y", "rotate_scale_deg": 360.`,
    `- scenarios[]: 2-4 operating/upset presets (e.g. Normal Design, Isolate Valve, Over-Temperature).`,
    `- storyboard[]: optional 3-4 camera shots covering 0..duration_s for 1-click MP4 video export.`,
    ``,
    `UPLOADED UXML TOPOLOGY DIGEST:`,
    JSON.stringify(digest),
    ``,
    `USER SIMULATION GOAL:`,
    userGoal.trim() || "Create a realistic live thermal + pressure/flow simulation across all pipelines with interactive valve throttling, thermal heatmaps, upset scenarios, and a smooth camera tour ready for MP4 recording.",
  ].join("\n");
}
