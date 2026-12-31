import {
  buildAllGeomMacroCatalogSummary, buildAllSimMacroCatalogSummary, listPackColormaps,
  listRouteStrategies, listSocketCompatRules,
} from "../packs";
import type { MacroGeomDef } from "./geom/types";
import type { MacroSimDef } from "./sim/types";

export interface ChatPromptOptions {
  userRequest: string;
  customGeomMacros?: MacroGeomDef[];
  customSimMacros?: MacroSimDef[];
  currentMacroAssembly?: Record<string, unknown> | null;
  maxCatalogItems?: number;
}

/**
 * Generates a compact, live-catalog-grounded prompt instructing any LLM (ChatGPT, Claude, Gemini,
 * or local Ollama) to output `macro-assembly-v2` JSON — NEVER raw XML — which CutawayMotionStudio
 * deterministically compiles into a full renderable & simulatable `UXML-STUDIO-FULL` (.uxml) file.
 */
export function buildMacroChatToUxmlPrompt(opts: ChatPromptOptions): string {
  const geomCatalog = buildAllGeomMacroCatalogSummary(opts.customGeomMacros ?? []).slice(0, opts.maxCatalogItems ?? 36);
  const simCatalog = buildAllSimMacroCatalogSummary(opts.customSimMacros ?? []).slice(0, 16);
  const routeKinds = listRouteStrategies();
  const colormaps = listPackColormaps().map((c) => c.id);
  const compatSummary = listSocketCompatRules().slice(0, 12).map((r) => `${r.from_roles.join("/")} -> ${r.to_roles.join("/")} => ${r.default_route_kind}`);

  const lines: string[] = [
    `You are an engineering 3D cutaway & simulation architect for CutawayMotionStudio.`,
    `Return ONLY valid JSON with "schema_version": "macro-assembly-v2" (NO markdown prose, NO raw XML).`,
    `The studio will deterministically compile your compact JSON into full UXML-STUDIO-FULL (.uxml), validate it, dry-run the physics engine, and render it in 3D.`,
    ``,
    `SCHEMA RULES (macro-assembly-v2):`,
    `- Root: { "schema_version": "macro-assembly-v2", "title": string, "units": { "length": "mm" }, "instances": [...], "socket_routes": [...], "pid_loops": [...], "scenarios": [...], "animation_hints": { "cutaway_axis": "z", "storyboard_preset": "explainer_3shot", "duration_s": 16 } }`,
    `- instances[]: { "id": "E-101", "macro_id": "<from catalog>", "inputs": { ... }, "pos_mm": [x,y,z] OR "place": { "relative_to": "P-101", "offset_mm": [4200, 0, 0] } OR "place": { "snap_socket": "B1.top", "my_socket": "base" } }`,
    `- socket_routes[]: { "line_no": "HOT-101", "route_kind": "<optional, auto-picked if omitted>", "from_socket": "P-101.discharge", "to_socket": "E-101.shell_in", "od_mm": 200 }`,
    `- pid_loops[] (optional): { "id": "TIC-101", "measure": "E-101:shell_side.temp", "setpoint": 55, "manipulate": "FCV-101.opening", "reverse_acting": true }`,
    `- scenarios[] (optional): { "id": "trip", "label": "Pump / CW Trip!", "icon": "🚨", "overrides": { "P-101.speed": 0.0, "FCV-101.health": 0.05 } }`,
    `- Only reference macro_id and socket names that exist in the LIVE CATALOG below.`,
    ``,
    `AVAILABLE ROUTE KINDS: ${routeKinds.join(", ")}`,
    `AVAILABLE COLORMAPS: ${colormaps.length ? colormaps.join(", ") : "thermal, pressure, velocity, soc"}`,
    ...(compatSummary.length ? [`SMART SOCKET COMPATIBILITY: ${compatSummary.join(" | ")}`] : []),
    ``,
    `LIVE GEOMETRY MACRO CATALOG (${geomCatalog.length} blocks):`,
    JSON.stringify(geomCatalog),
    ``,
    `LIVE SIMULATION MACRO CATALOG (${simCatalog.length} blocks):`,
    JSON.stringify(simCatalog),
  ];

  if (opts.currentMacroAssembly) {
    lines.push(
      ``,
      `EXISTING ASSEMBLY TO EDIT (preserve untouched instances/routes unless requested):`,
      JSON.stringify(opts.currentMacroAssembly),
    );
  }

  lines.push(``, `USER REQUEST:`, opts.userRequest.trim() || "Build a heated water skid with a feed pump, shell-and-tube heat exchanger, PID cooling valve, and a cooling-water trip scenario.");
  return lines.join("\n");
}

/**
 * Generates a targeted self-healing repair prompt when preflight compilation or the 8-step
 * simulation dry-run detects broken sockets, unknown macros, or NaN states.
 */
export function buildMacroChatRepairPrompt(
  brokenJsonText: string,
  errors: { code: string; message: string }[],
): string {
  return [
    `The previous "macro-assembly-v2" JSON failed CutawayMotionStudio preflight / dry-run verification.`,
    `Fix ONLY the listed errors and return the complete corrected raw JSON (no markdown commentary):`,
    ``,
    `ERRORS TO FIX:`,
    ...errors.map((e, i) => `${i + 1}. [${e.code}] ${e.message}`),
    ``,
    `PREVIOUS JSON:`,
    brokenJsonText.trim(),
  ].join("\n");
}
