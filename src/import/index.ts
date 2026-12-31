export { synthesizeArchThermalZones, type ArchAutoZoneResult } from "./archAutoZoneSynth";
export { classifyDxfLayerRole, extrudeDxfFloorplanSubtree } from "./dxfFloorplanExtruder";
export { importDxf } from "./dxfImporter";
export { importGlb } from "./glbImporter";
export { importIfc } from "./ifcImporter";
export { metadataRegistry, type NodeEngineeringMetadata } from "./metadataRegistry";
export { probeLocalOcct, registerLocalOcctFiles, type OcctStatus } from "./occtAdapter";
export { assetRegistry } from "./registry";
export { sha256Hex, slugId } from "./sha256";
export { importStep } from "./stepImporter";
export * from "./uxml";
export type {
  DxfFloorplanOptions, DxfImportMode, IfcImportOptions, ImportDiagnostic,
  ImportOptions, ImportResult, OcctTessellationParams, ParsedGeometryBundle,
} from "./types";

import { importDxf } from "./dxfImporter";
import { importGlb } from "./glbImporter";
import { importIfc } from "./ifcImporter";
import { importStep } from "./stepImporter";
import type { ImportOptions, ImportResult } from "./types";
import { importUxml } from "./uxml";

export async function importCadOrMeshFile(file: File, opts: ImportOptions): Promise<ImportResult> {
  const lower = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  if (lower.endsWith(".glb") || lower.endsWith(".gltf")) return importGlb(file.name, buf, opts);
  if (lower.endsWith(".dxf")) return importDxf(file.name, buf, opts);
  if (lower.endsWith(".step") || lower.endsWith(".stp")) return importStep(file.name, buf, opts);
  if (lower.endsWith(".ifc")) return importIfc(file.name, buf, opts);
  if (lower.endsWith(".uxml") || lower.endsWith(".xml")) return importUxml(file.name, buf, opts);
  return { ok: false, diagnostics: [{ severity: "error", code: "UNSUPPORTED_EXT", message: `Unsupported file '${file.name}'.` }] };
}
