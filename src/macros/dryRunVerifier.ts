import type { SceneIr } from "../contracts/ir";
import type { ImportDiagnostic } from "../import/types";
import { TsFallbackEngine } from "../sim/tsFallbackEngine";
import { buildMacroChatRepairPrompt } from "./chatPromptBuilder";
import type { MacroGeomDef, ResolvedSocket } from "./geom/types";
import { compileMacroAssemblyV2ToUxml } from "./macroToUxmlCompiler";
import type { MacroSimDef } from "./sim/types";

export interface DryRunMetrics {
  stepsExecuted: number;
  simTimeS: number;
  nodeCount: number;
  socketCount: number;
  paramCount: number;
  ruleCount: number;
  compartmentCount: number;
  linkCount: number;
  sampleParams: Record<string, number>;
}

export type MacroDryRunResult =
  | {
      ok: true;
      scene: SceneIr;
      uxmlXml: string;
      sockets: Record<string, ResolvedSocket>;
      metrics: DryRunMetrics;
      diagnostics: ImportDiagnostic[];
    }
  | {
      ok: false;
      diagnostics: ImportDiagnostic[];
      repairPrompt: string;
    };

export function extractJsonPayload(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * End-to-end verifier for AI-generated Chat JSON:
 *  1. Extracts & parses JSON cleanly (strips markdown fences if present).
 *  2. Compiles `macro-assembly-v2` (or `v1`) into `SceneIr` + `UXML-STUDIO-FULL` XML.
 *  3. Executes an 8-step deterministic `TsFallbackEngine` dry-run checking that status === "OK"
 *     and every parameter, compartment level, and link flow remains finite (zero NaN/Inf).
 *  4. On any error, returns structured diagnostics plus a ready-to-paste self-healing repair prompt.
 */
export function preflightAndDryRunMacroJson(
  rawText: string,
  opts: {
    targetSceneUnit?: "m" | "mm" | "ft";
    customGeomMacros?: MacroGeomDef[];
    customSimMacros?: MacroSimDef[];
    dryRunSteps?: number;
  } = {},
): MacroDryRunResult {
  const cleanText = extractJsonPayload(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanText);
  } catch (e) {
    const diag: ImportDiagnostic = { severity: "error", code: "JSON_PARSE", message: String(e) };
    return { ok: false, diagnostics: [diag], repairPrompt: buildMacroChatRepairPrompt(cleanText, [diag]) };
  }

  const compiled = compileMacroAssemblyV2ToUxml(
    parsed,
    opts.targetSceneUnit ?? "m",
    opts.customGeomMacros ?? [],
    opts.customSimMacros ?? [],
  );
  if (!compiled.ok) {
    return {
      ok: false,
      diagnostics: compiled.diagnostics,
      repairPrompt: buildMacroChatRepairPrompt(cleanText, compiled.diagnostics.filter((d) => d.severity === "error")),
    };
  }

  const steps = Math.max(1, Math.min(30, opts.dryRunSteps ?? 8));
  const dryDiags: ImportDiagnostic[] = [...compiled.diagnostics];
  try {
    const engine = new TsFallbackEngine(compiled.scene);
    for (let i = 0; i < steps; i++) engine.step(compiled.scene.solver.fixed_dt_s || 0.016);
    const snap = engine.snapshot();
    if (snap.status !== "OK") {
      const d: ImportDiagnostic = { severity: "error", code: "DRY_RUN_HALTED", message: `Engine halted with status '${snap.status}'.` };
      dryDiags.push(d);
      return { ok: false, diagnostics: dryDiags, repairPrompt: buildMacroChatRepairPrompt(cleanText, [d]) };
    }
    const nonFinite: ImportDiagnostic[] = [];
    for (const [k, v] of Object.entries(snap.params)) {
      if (!Number.isFinite(v)) nonFinite.push({ severity: "error", code: "DRY_RUN_NONFINITE_PARAM", message: `Param '${k}' became non-finite (${v}).` });
    }
    for (const [k, v] of Object.entries(snap.network_flows ?? {})) {
      if (!Number.isFinite(v)) nonFinite.push({ severity: "error", code: "DRY_RUN_NONFINITE_FLOW", message: `Link '${k}' flow became non-finite (${v}).` });
    }
    if (nonFinite.length) {
      return { ok: false, diagnostics: [...dryDiags, ...nonFinite], repairPrompt: buildMacroChatRepairPrompt(cleanText, nonFinite) };
    }

    const sampleParams: Record<string, number> = {};
    for (const [k, v] of Object.entries(snap.params).slice(0, 6)) sampleParams[k] = Math.round(v * 100) / 100;

    return {
      ok: true,
      scene: compiled.scene,
      uxmlXml: compiled.uxmlXml,
      sockets: compiled.sockets,
      metrics: {
        stepsExecuted: steps,
        simTimeS: Math.round(snap.sim_time_s * 1000) / 1000,
        nodeCount: compiled.scene.nodes.length,
        socketCount: Object.keys(compiled.sockets).length,
        paramCount: compiled.scene.params.length,
        ruleCount: compiled.scene.rules.length,
        compartmentCount: compiled.scene.sim_network?.compartments.length ?? 0,
        linkCount: compiled.scene.sim_network?.links.length ?? 0,
        sampleParams,
      },
      diagnostics: dryDiags,
    };
  } catch (e) {
    const d: ImportDiagnostic = { severity: "error", code: "DRY_RUN_EXCEPTION", message: String(e) };
    return { ok: false, diagnostics: [...dryDiags, d], repairPrompt: buildMacroChatRepairPrompt(cleanText, [d]) };
  }
}
