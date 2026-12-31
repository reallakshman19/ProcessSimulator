import type { AudienceShellId, DomainPackId, MaterialPreset, MaterialSpec } from "../contracts/ir";
import type { MacroGeomDef } from "../macros/geom/types";
import type { MacroSimDef } from "../macros/sim/types";
import type { ScalarColormapDef } from "./types";

export type DeclarativeRoutePathMode = "orthogonal_fillet" | "catmull_sag" | "twin_parallel" | "straight";
export type DeclarativeRouteSectionKind = "tube" | "rect_box" | "jacketed_tube";

export interface DeclarativeDefaultLinkSpec {
  kind?: "flow" | "heat_transfer";
  conductance?: number;
  exponent?: number;
  one_way?: boolean;
  delay_s?: number;
  exchange_scalar?: string;
}

export interface DeclarativeRouteProfileSpec {
  kind: string;
  label: string;
  path_mode: DeclarativeRoutePathMode;
  section_kind: DeclarativeRouteSectionKind;
  material_preset?: MaterialPreset;
  color: string;
  secondary_color?: string;
  jacket_color?: string;
  jacket_opacity?: number;
  flow_stripe?: boolean;
  flow_color?: string;
  flow_speed?: number;
  radius_scale?: number;
  sag_ratio?: number;
  separation_ratio?: number;
  clip_mask?: number;
  tags?: string[];
  default_link?: DeclarativeDefaultLinkSpec;
}

export interface SocketCompatRuleSpec {
  id?: string;
  from_roles: string[];
  to_roles: string[];
  default_route_kind: string;
  bidirectional?: boolean;
  label?: string;
}

export type DeclarativeExportSection = "params" | "compartments" | "links" | "nodes" | "joints" | "scenarios";

export interface DeclarativeExportTemplateSpec {
  id: string;
  label: string;
  format: "csv_table" | "html_card";
  filename_suffix?: string;
  title_prefix?: string;
  accent_color?: string;
  include_hypothesis_box?: boolean;
  sections: DeclarativeExportSection[];
}

export interface UniversalPackPresetSpec {
  id: string;
  label: string;
  icon?: string;
  subtitle?: string;
  kind: "ir" | "macro";
  audiences: AudienceShellId[];
  data: Record<string, unknown>;
}

/**
 * 100% Declarative Portable Domain Pack (`.cmspack.json`).
 * Zero executable TypeScript/JS required — compiles safely at runtime into a full `DomainPackV2`.
 */
export interface UniversalPackV1 {
  schema_version: "universal-pack-v1";
  id: DomainPackId;
  version: string;
  label: string;
  icon?: string;
  description: string;
  author?: string;
  license?: string;
  tags?: string[];
  audiences: AudienceShellId[];
  geom_macros?: MacroGeomDef[];
  sim_macros?: MacroSimDef[];
  material_swatches?: Partial<MaterialSpec>[];
  route_profiles?: DeclarativeRouteProfileSpec[];
  socket_compat_rules?: SocketCompatRuleSpec[];
  colormaps?: ScalarColormapDef[];
  export_templates?: DeclarativeExportTemplateSpec[];
  presets?: UniversalPackPresetSpec[];
}

export interface StoredUniversalPackRecord {
  id: DomainPackId;
  fingerprint: string;
  installed_at_iso: string;
  enabled: boolean;
  source: "file_import" | "json_paste" | "url_fetch" | "starter_catalog" | "published_scene";
  pack: UniversalPackV1;
}

export interface UniversalPackValidationIssue {
  path: string;
  message: string;
}

export type UniversalPackValidationResult =
  | { ok: true; pack: UniversalPackV1 }
  | { ok: false; issues: UniversalPackValidationIssue[] };
