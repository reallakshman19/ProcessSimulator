import type { MaterialSpec, NodeBindingsSpec, NodeKind, NodeSpec, RevealAxis, Vec3 } from "../../contracts/ir";
import type { ImportDiagnostic } from "../../import/types";
import type { UxmlAnchor, UxmlComponent, UxmlPort } from "../../import/uxml/types";

export type ExprNum = number | string;
export type ExprVec3 = [ExprNum, ExprNum, ExprNum];
export interface MacroInputFieldSpec { type: "number" | "integer" | "boolean" | "string"; label?: string; unit: string; min?: number; max?: number; step?: number; default: number | boolean | string; }
export interface MacroRepeatSpec { mode: "linear" | "polar_z" | "polar_y" | "polar_x"; count: ExprNum; step_pos?: ExprVec3; radius?: ExprNum; start_deg?: ExprNum; sweep_deg?: ExprNum; }
export interface MacroRevealSpec { axis: RevealAxis | string; progress?: ExprNum; }
export interface MacroPartSpec {
  id: string; name?: string; op: Exclude<NodeKind, "imported_mesh">; parent?: string; material?: string; when?: string;
  visible?: boolean | ExprNum; clippable?: boolean; clip_mask?: number; instanced?: boolean; tags?: string[];
  pivot?: ExprVec3; pos?: ExprVec3; rot_deg?: ExprVec3; scale?: ExprVec3; explode?: ExprVec3;
  reveal?: MacroRevealSpec; geom?: Record<string, unknown>; bindings?: Partial<Record<keyof NodeBindingsSpec, unknown>>; repeat?: MacroRepeatSpec;
}
export interface MacroSocketSpec { role?: string; pos: ExprVec3; dir: ExprVec3; bore_mm?: ExprNum; node_part?: string; }

/** Phase E7: Embedded physics/simulation DNA carried directly on a geometry macro. */
export interface MacroSimTemplateCompartment {
  local_id: string;
  label?: string;
  capacity: number;
  initial_inventory: number;
  potential_min?: number;
  potential_max?: number;
  is_boundary?: boolean;
  scalars?: Record<string, number>;
  scalar_sources?: Record<string, number>;
}

export interface MacroSimTemplateLink {
  local_id: string;
  kind?: "flow" | "heat_transfer";
  exchange_scalar?: string;
  from: string;
  to: string;
  conductance: number;
  one_way?: boolean;
  delay_s?: number;
}

export interface MacroSimTemplatePartBinding {
  compartment?: string;
  field_scalar?: string;
  colormap?: string;
  min?: number;
  max?: number;
  strength?: number;
  fill_compartment?: string;
}

export interface MacroSimTemplateSpec {
  compartments: MacroSimTemplateCompartment[];
  internal_links?: MacroSimTemplateLink[];
  socket_to_compartment?: Record<string, string>;
  part_bindings?: Record<string, MacroSimTemplatePartBinding>;
}

export interface MacroGeomDef {
  schema_version: "macro-geom-v1";
  macro_id: string;
  title: string;
  description?: string;
  uxml_type?: string;
  inputs_schema: Record<string, MacroInputFieldSpec>;
  materials?: Partial<MaterialSpec>[];
  parts: MacroPartSpec[];
  sockets: Record<string, MacroSocketSpec>;
  sim_template?: MacroSimTemplateSpec;
}

export interface MacroAttachSpec { my_socket: string; to_socket: string; }

/** Phase E7: High-level relational placement so AI chat never has to guess raw coordinates. */
export interface MacroPlacementSpec {
  relative_to?: string;
  offset_mm?: Vec3;
  snap_socket?: string;
  my_socket?: string;
}

export interface MacroGeomInstance {
  id: string;
  name?: string;
  macro_id: string;
  inputs?: Record<string, number | boolean | string>;
  pos_mm?: Vec3;
  rot_deg?: Vec3;
  attach?: MacroAttachSpec;
  place?: MacroPlacementSpec;
}

export interface ResolvedSocket { fqn: string; instanceId: string; socketName: string; role: string; posScene: Vec3; posMm: Vec3; dirWorld: Vec3; boreScene: number; boreMm: number; nodeId?: string; uxmlPortId?: string; }
export interface PartWorldBounds { fqn: string; nodeId: string; center: Vec3; halfExtents: Vec3; }
export interface CompiledGeomOutput { ok: true; materials: MaterialSpec[]; nodes: NodeSpec[]; sockets: Record<string, ResolvedSocket>; partBounds: Record<string, PartWorldBounds>; nodeIdByPartFqn: Record<string, string>; uxmlComponents: UxmlComponent[]; uxmlAnchors: UxmlAnchor[]; uxmlPorts: UxmlPort[]; counts: Record<string, number>; diagnostics: ImportDiagnostic[]; }
export type CompiledGeomResult = CompiledGeomOutput | { ok: false; diagnostics: ImportDiagnostic[] };
