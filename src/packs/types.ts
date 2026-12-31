import type {
  AudienceShellId, DomainPackId, EngineFrame, MaterialSpec, SceneIr,
  SimCompartmentSpec, SimFlowLinkSpec,
} from "../contracts/ir";
import type { MacroGeomDef } from "../macros/geom/types";
import type { MacroSimDef } from "../macros/sim/types";
import type { DeclarativeRouteProfileSpec, SocketCompatRuleSpec } from "./universalPackTypes";
import type { RouteStrategyFn } from "../macros/socketRouter";

export interface ScalarColormapStop {
  t: number;
  hex: string;
}

export interface ScalarColormapDef {
  id: string;
  label: string;
  unit?: string;
  minDefault?: number;
  maxDefault?: number;
  stops: ScalarColormapStop[];
}

export interface PackExportArtifact {
  filename: string;
  mimeType: string;
  content: string;
}

export interface PackExporterDef {
  id: string;
  label: string;
  extension: string;
  mimeType?: string;
  exportScene: (scene: SceneIr, frame: EngineFrame | null) => PackExportArtifact;
}

export interface PackPresetDef {
  id: string;
  label: string;
  icon?: string;
  subtitle?: string;
  kind: "ir" | "macro";
  audiences: AudienceShellId[];
  data: Record<string, unknown>;
}

export interface PackNetworkTemplate {
  id: string;
  label: string;
  description?: string;
  compartments: SimCompartmentSpec[];
  links: SimFlowLinkSpec[];
}

export interface LazyDomainPackMeta {
  id: DomainPackId;
  label: string;
  icon?: string;
  description: string;
  audiences: AudienceShellId[];
}

export interface DomainPackV2 {
  id: DomainPackId;
  version: string;
  label: string;
  icon?: string;
  description: string;
  audiences: AudienceShellId[];
  geomMacros: MacroGeomDef[];
  simMacros: MacroSimDef[];
  materialPresets?: Partial<MaterialSpec>[];
  routeKinds?: string[];
  routeProfiles?: DeclarativeRouteProfileSpec[];
  socketRules?: SocketCompatRuleSpec[];
  routeStrategies?: Record<string, RouteStrategyFn>;
  colormaps?: Record<string, ScalarColormapDef>;
  exporters?: PackExporterDef[];
  presets?: PackPresetDef[];
  hydraulics?: typeof import("./hydraulicProfile").hydraulicProfile;
  networkTemplates?: PackNetworkTemplate[];
}

export type DomainPack = DomainPackV2;
