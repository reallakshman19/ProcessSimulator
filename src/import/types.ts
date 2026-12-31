import type { ImportedAssetSpec, LengthUnit, Vec3 } from "../contracts/ir";
import type { UxmlImportLayers, UxmlSubtreePayload } from "./uxml/types";
export interface ParsedGeometryBundle { assetId: string; format: "glb" | "dxf" | "step" | "ifc"; positions: Float32Array; normals?: Float32Array; indices: Uint32Array | null; lines: Float32Array; points: Float32Array; bboxMin: Vec3; bboxMax: Vec3; sourceUnit: LengthUnit; scaleToMeters: number; }
export interface ImportDiagnostic { severity: "info" | "warn" | "error"; code: string; message: string; }
export interface OcctTessellationParams { linearDeflection?: number; angularDeflection?: number; runtimeBaseUrl?: string; }
export type DxfImportMode = "wireframe" | "floorplan_3d";
export interface DxfFloorplanOptions { wallHeight?: number; wallThickness?: number; slabThickness?: number; windowSillHeight?: number; windowHeight?: number; doorHeight?: number; defaultLayerRole?: "wall" | "slab" | "column" | "glazing" | "ignore"; }
export interface IfcImportOptions { autoFloorLiftJoint?: boolean; floorLiftSpacing?: number; autoInstanceColumns?: boolean; }
export interface ImportOptions { explicitUnitOverride?: LengthUnit; targetSceneUnit: "m" | "mm" | "ft"; arcStepDeg?: number; useLocalOcct?: boolean; occtParams?: OcctTessellationParams; uxmlLayers?: Partial<UxmlImportLayers>; dxfMode?: DxfImportMode; dxfFloorplan?: DxfFloorplanOptions; ifcOptions?: IfcImportOptions; }
export type ImportResult = { ok: true; asset: ImportedAssetSpec; geometry?: ParsedGeometryBundle; subtree?: UxmlSubtreePayload; diagnostics: ImportDiagnostic[] } | { ok: false; needsUnitOverride?: boolean; diagnostics: ImportDiagnostic[] };
