import type { AudienceShellId, SceneIr } from "../contracts/ir";
import { validateSceneIr } from "../contracts/validate";
import { validateMathExpr } from "../macros/exprEval";
import type { MacroGeomDef } from "../macros/geom/types";
import type { MacroSimDef } from "../macros/sim/types";
import { compileDeclarativeExporter } from "./declarativeExporters";
import { compileDeclarativeRouteStrategy } from "./declarativeRoutes";
import type { DomainPackV2, PackExporterDef, PackPresetDef, ScalarColormapDef } from "./types";
import type {
  DeclarativeExportTemplateSpec,
  DeclarativeRouteProfileSpec,
  UniversalPackV1,
  UniversalPackValidationIssue,
  UniversalPackValidationResult,
} from "./universalPackTypes";

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const ROUTE_KIND_RE = /^[a-z0-9][a-z0-9_-]{1,36}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PATH_MODES = new Set(["orthogonal_fillet", "catmull_sag", "twin_parallel", "straight"]);
const SECTION_KINDS = new Set(["tube", "rect_box", "jacketed_tube"]);
const EXPORT_SECTIONS = new Set(["params", "compartments", "links", "nodes", "joints", "scenarios"]);

/**
 * Deterministic SHA-256 fingerprint (uses WebCrypto subtle when available, deterministic 64-hex hash fallback).
 */
export async function computePackFingerprint(pack: UniversalPackV1): Promise<string> {
  const canonical = JSON.stringify(pack);
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const bytes = new TextEncoder().encode(canonical);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch { /* fallback below */ }
  return packChangeKey(canonical);
}

// Synchronous change detection for bundled definitions and restricted runtimes.
// This key is never used to authenticate a pack.
export function packChangeKey(canonical:string):string {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const hashes = seeds.map((s) => s >>> 0);
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    for (let k = 0; k < 8; k++) hashes[k] = Math.imul(hashes[k] ^ (ch + k * 31), 0x01000193) >>> 0;
  }
  return hashes.map((h) => h.toString(16).padStart(8, "0")).join("");
}

/**
 * Strict fail-closed validator for `UniversalPackV1` (`.cmspack.json`).
 * Rejects invalid schema, bad hex colors, malformed math expressions, or invalid IR presets.
 */
export function validateUniversalPackV1(raw: unknown): UniversalPackValidationResult {
  const issues: UniversalPackValidationIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, issues: [{ path: "$", message: "Universal pack must be a JSON object." }] };
  }
  const o = raw as Record<string, unknown>;
  if (o.schema_version !== "universal-pack-v1") push("schema_version", "Expected 'universal-pack-v1'.");
  if (typeof o.id !== "string" || ["constructor", "prototype"].includes(o.id) || !PACK_ID_RE.test(o.id)) push("id", "Must be lowercase kebab-case slug (2-49 chars).");
  if (typeof o.version !== "string" || !o.version.trim()) push("version", "Required string.");
  if (typeof o.label !== "string" || !o.label.trim()) push("label", "Required string.");
  if (typeof o.description !== "string" || !o.description.trim()) push("description", "Required string.");
  if (!Array.isArray(o.audiences) || !o.audiences.length || !o.audiences.every((a) => typeof a === "string" && a.trim().length > 0)) {
    push("audiences", "Requires >= 1 audience shell id (e.g. 'studio', 'architect', 'kids').");
  }

  if (o.geom_macros !== undefined) {
    if (!Array.isArray(o.geom_macros)) push("geom_macros", "Must be an array.");
    else o.geom_macros.forEach((m, i) => {
      const gm = m as Record<string, unknown>;
      if (gm?.schema_version !== "macro-geom-v1") push(`geom_macros[${i}].schema_version`, "Expected 'macro-geom-v1'.");
      if (typeof gm?.macro_id !== "string" || !gm.macro_id.trim()) push(`geom_macros[${i}].macro_id`, "Missing macro_id.");
      const path = "geom_macros[" + i + "]";
      if (!Array.isArray(gm?.parts) || !gm.parts.length) return push(path + ".parts", "Expected nonempty parts.");
      const ids = new Set<string>();
      const kinds = new Set(["group","box","cylinder","capsule","plate","torus","tube","coil","mesh_grid","fluid_volume","revolve_profile","extrude_profile"]);
      const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
      const vec = (x: unknown) => Array.isArray(x) && x.length === 3 && x.every(v => Number.isFinite(v) || (typeof v === "string" && validateMathExpr(v).ok));
      const mats = new Set<string>();
      if (gm.materials !== undefined) {
        if (!Array.isArray(gm.materials)) push(path + ".materials", "Expected array.");
        else for (const mat of gm.materials) {
          if (!record(mat)) push(path + ".materials", "Invalid material.");
          else mats.add(String(mat.id ?? "mat"));
        }
      }
      gm.parts.forEach((part, j) => {
        const at = path + ".parts[" + j + "]";
        if (!record(part)) return push(at, "Expected part record.");
        if (typeof part.op !== "string" || !kinds.has(part.op)) push(at + ".op", "Unsupported part kind.");
        if (part.parent !== undefined && !ids.has(String(part.parent))) push(at + ".parent", "Expected an earlier parent part.");
        if (part.material !== undefined && !mats.has(String(part.material))) push(at + ".material", "Unknown material.");
        if (typeof part.id !== "string" || !part.id.trim() || ids.has(part.id)) push(at + ".id", "Missing or duplicate part ID.");
        else ids.add(part.id);
        for (const key of ["pos","rot_deg","scale","explode","pivot"]) {
          if (key in part && !vec(part[key])) push(at + "." + key, "Invalid vector.");
        }
        for (const key of ["geom","bindings","repeat","reveal"]) {
          if (key in part && !record(part[key])) push(at + "." + key, "Expected record.");
        }
      });
      if (gm.sockets !== undefined) {
        if (!record(gm.sockets)) push(path + ".sockets", "Expected socket map.");
        else for (const [name, socket] of Object.entries(gm.sockets)) {
          if (!record(socket) || !vec(socket.pos) || !vec(socket.dir) ||
            (socket.node_part !== undefined && !ids.has(String(socket.node_part)))) push(path + ".sockets." + name, "Invalid socket or part reference.");
        }
      }
    });
  }

  if (o.sim_macros !== undefined) {
    if (!Array.isArray(o.sim_macros)) push("sim_macros", "Must be an array.");
    else o.sim_macros.forEach((m, i) => {
      const sm = m as Record<string, unknown>;
      if (sm?.schema_version !== "macro-sim-v1") push(`sim_macros[${i}].schema_version`, "Expected 'macro-sim-v1'.");
      if (typeof sm?.macro_id !== "string" || !sm.macro_id.trim()) push(`sim_macros[${i}].macro_id`, "Missing macro_id.");
      if (!Array.isArray(sm?.required_sockets) || !sm.required_sockets.every(k=>typeof k==="string"))
        push(`sim_macros[${i}].required_sockets`, "Expected socket names.");
      for (const key of ["controls","states","rules","socket_bindings"]) {
        const entries=sm?.[key];
        if (key==="socket_bindings" && entries===undefined) continue;
        if (!Array.isArray(entries) || !entries.every(entry=>entry && typeof entry==="object" && !Array.isArray(entry)))
          push(`sim_macros[${i}].${key}`, "Expected an array of records.");
      }
      if (Array.isArray(sm?.rules)) {
        (sm.rules as Record<string, unknown>[]).forEach((r, ri) => {
          if (r?.kind === "expr" && typeof r.expression === "string") {
            const chk = validateMathExpr(r.expression);
            if (!chk.ok) push(`sim_macros[${i}].rules[${ri}].expression`, chk.error);
          }
        });
      }
    });
  }

  if (o.route_profiles !== undefined) {
    if (!Array.isArray(o.route_profiles)) push("route_profiles", "Must be an array.");
    else o.route_profiles.forEach((rp, i) => {
      const p = rp as Record<string, unknown>;
      if (typeof p?.kind !== "string" || !ROUTE_KIND_RE.test(p.kind)) push(`route_profiles[${i}].kind`, "Invalid route kind slug.");
      if (typeof p?.label !== "string" || !p.label.trim()) push(`route_profiles[${i}].label`, "Missing label.");
      if (!PATH_MODES.has(String(p?.path_mode))) push(`route_profiles[${i}].path_mode`, "Invalid path_mode.");
      if (!SECTION_KINDS.has(String(p?.section_kind))) push(`route_profiles[${i}].section_kind`, "Invalid section_kind.");
      if (typeof p?.color !== "string" || !HEX_RE.test(p.color)) push(`route_profiles[${i}].color`, "Expected #RRGGBB hex.");
      for (const optHex of ["secondary_color", "jacket_color", "flow_color"]) {
        if (p?.[optHex] !== undefined && (typeof p[optHex] !== "string" || !HEX_RE.test(p[optHex] as string))) {
          push(`route_profiles[${i}].${optHex}`, "Expected #RRGGBB hex.");
        }
      }
    });
  }

  if (o.colormaps !== undefined) {
    if (!Array.isArray(o.colormaps)) push("colormaps", "Must be an array.");
    else o.colormaps.forEach((cm, i) => {
      const c = cm as Record<string, unknown>;
      if (typeof c?.id !== "string" || !c.id.trim()) push(`colormaps[${i}].id`, "Missing id.");
      if (!Array.isArray(c?.stops) || c.stops.length < 2) push(`colormaps[${i}].stops`, "Need >= 2 color stops.");
      else (c.stops as Record<string, unknown>[]).forEach((st, si) => {
        if (typeof st?.t !== "number" || st.t < 0 || st.t > 1) push(`colormaps[${i}].stops[${si}].t`, "Stop t must be in [0,1].");
        if (typeof st?.hex !== "string" || !HEX_RE.test(st.hex)) push(`colormaps[${i}].stops[${si}].hex`, "Expected #RRGGBB hex.");
      });
    });
  }

  if (o.export_templates !== undefined) {
    if (!Array.isArray(o.export_templates)) push("export_templates", "Must be an array.");
    else o.export_templates.forEach((et, i) => {
      const e = et as Record<string, unknown>;
      if (typeof e?.id !== "string" || !e.id.trim()) push(`export_templates[${i}].id`, "Missing id.");
      if (e?.format !== "csv_table" && e?.format !== "html_card") push(`export_templates[${i}].format`, "Expected 'csv_table' or 'html_card'.");
      if (!Array.isArray(e?.sections) || !e.sections.length || !e.sections.every((s) => EXPORT_SECTIONS.has(String(s)))) {
        push(`export_templates[${i}].sections`, "Requires >= 1 valid export section.");
      }
    });
  }

  if (o.presets !== undefined) {
    if (!Array.isArray(o.presets)) push("presets", "Must be an array.");
    else o.presets.forEach((pr, i) => {
      const p = pr as Record<string, unknown>;
      if (typeof p?.id !== "string" || !p.id.trim()) push(`presets[${i}].id`, "Missing id.");
      if (p?.kind !== "ir" && p?.kind !== "macro") push(`presets[${i}].kind`, "Expected 'ir' or 'macro'.");
      if (!p?.data || typeof p.data !== "object") push(`presets[${i}].data`, "Missing preset data object.");
      else if (p.kind === "ir") {
        const irRes = validateSceneIr(p.data);
        if (!irRes.ok) {
          for (const iss of irRes.issues.slice(0, 4)) push(`presets[${i}].data.${iss.path}`, iss.message);
        }
      }
    });
  }

  return issues.length === 0 ? { ok: true, pack: raw as UniversalPackV1 } : { ok: false, issues };
}

/**
 * Compiles a validated declarative `UniversalPackV1` into a runtime `DomainPackV2`.
 */
export function compileUniversalPackToDomainPack(pack: UniversalPackV1): DomainPackV2 {
  const routeStrategies: Record<string, ReturnType<typeof compileDeclarativeRouteStrategy>> = {};
  const routeKinds: string[] = [];
  for (const rp of pack.route_profiles ?? []) {
    routeKinds.push(rp.kind);
    routeStrategies[rp.kind] = compileDeclarativeRouteStrategy(rp, false);
  }

  const colormaps: Record<string, ScalarColormapDef> = {};
  for (const cm of pack.colormaps ?? []) colormaps[cm.id] = cm;

  const exporters: PackExporterDef[] = (pack.export_templates ?? []).map(compileDeclarativeExporter);
  const presets: PackPresetDef[] = (pack.presets ?? []).map((pr) => ({
    id: pr.id,
    packId: pack.id,
    label: pr.label,
    icon: pr.icon,
    subtitle: pr.subtitle,
    kind: pr.kind,
    audiences: pr.audiences,
    data: pr.data,
  }));

  return {
    id: pack.id,
    version: pack.version,
    label: pack.label,
    icon: pack.icon ?? "📦",
    description: pack.description,
    audiences: pack.audiences,
    geomMacros: (pack.geom_macros ?? []).map(m=>({...m,inputs_schema:m.inputs_schema ?? {},sockets:m.sockets ?? {}})),
    simMacros: pack.sim_macros ?? [],
    materialPresets: pack.material_swatches,
    routeKinds,
    routeProfiles: pack.route_profiles,
    socketRules: pack.socket_compat_rules,
    routeStrategies,
    colormaps: Object.keys(colormaps).length ? colormaps : undefined,
    exporters: exporters.length ? exporters : undefined,
    presets: presets.length ? presets : undefined,
  };
}

/**
 * Bundles the active scene (plus optional custom macros, routes & colormaps) into a portable `.cmspack.json`.
 */
export function exportSceneAsUniversalPack(
  scene: SceneIr,
  opts: {
    id?: string;
    label?: string;
    icon?: string;
    description?: string;
    author?: string;
    audiences?: AudienceShellId[];
    geomMacros?: MacroGeomDef[];
    simMacros?: MacroSimDef[];
    routeProfiles?: DeclarativeRouteProfileSpec[];
    colormaps?: ScalarColormapDef[];
  } = {},
): UniversalPackV1 {
  const safeId = (opts.id ?? scene.scene_id)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "custom-pack";

  const exportTemplates: DeclarativeExportTemplateSpec[] = [
    {
      id: `${safeId}_data_csv`,
      label: `${opts.label ?? scene.title} Data CSV`,
      format: "csv_table",
      filename_suffix: "data",
      sections: ["params", "compartments", "links"],
    },
    {
      id: `${safeId}_summary_card`,
      label: `${opts.label ?? scene.title} Summary Sheet`,
      format: "html_card",
      filename_suffix: "summary",
      accent_color: "#0284c7",
      include_hypothesis_box: true,
      sections: ["params", "compartments", "links", "scenarios"],
    },
  ];

  const clonedScene: SceneIr = JSON.parse(JSON.stringify(scene));
  clonedScene.domain_packs = Array.from(new Set([...(clonedScene.domain_packs ?? []), safeId]));

  return {
    schema_version: "universal-pack-v1",
    id: safeId,
    version: "1.0.0",
    label: opts.label ?? scene.title,
    icon: opts.icon ?? "🌐",
    description: opts.description ?? scene.description ?? `Published Universal Pack from ${scene.title}.`,
    author: opts.author ?? "Local Studio Author",
    license: "MIT",
    audiences: opts.audiences?.length ? opts.audiences : ["studio", "architect", "kids"],
    geom_macros: opts.geomMacros ?? [],
    sim_macros: opts.simMacros ?? [],
    route_profiles: opts.routeProfiles ?? [],
    colormaps: opts.colormaps ?? [],
    export_templates: exportTemplates,
    presets: [
      {
        id: `${safeId}_main`,
        label: scene.title,
        icon: opts.icon ?? "🌐",
        subtitle: scene.description?.slice(0, 72) ?? "Published interactive 3D simulation",
        kind: "ir",
        audiences: opts.audiences?.length ? opts.audiences : ["studio", "architect", "kids"],
        data: clonedScene as unknown as Record<string, unknown>,
      },
    ],
  };
}
