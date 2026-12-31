export { compileMacroAssembly, compileOrApplyMacroJson, type MacroAnnotationSpec, type MacroAssemblyCompileResult, type MacroAssemblyV1 } from "./assemblyCompiler";
export { buildMacroChatRepairPrompt, buildMacroChatToUxmlPrompt, type ChatPromptOptions } from "./chatPromptBuilder";
export { extractJsonPayload, preflightAndDryRunMacroJson, type DryRunMetrics, type MacroDryRunResult } from "./dryRunVerifier";
export { buildDualMacroAiPrompt, buildStage1ModelAiPrompt, buildStage2DirectorAiPrompt, EXAMPLE_MACRO_ASSEMBLIES, TWO_STAGE_BENCHMARKS } from "./exampleAssemblies";
export { buildImageToMacroPrompt, buildUxmlOverlayPrompt } from "./visionPromptBuilder";
export { evalMathExpr, evalNumOrExpr, evalTable1D, extractExprIdentifiers, validateMathExpr } from "./exprEval";
export { buildGeomMacroCatalogSummary, BUILTIN_GEOM_MACROS } from "./geom/builtinGeomMacros";
export { expandGeomMacroInstances } from "./geom/geomMacroEngine";
export * from "./geom/types";
export { loadMacroLibrary, persistMacroLibrary, validateMacroPackJson, type SavedMacroLibrary } from "./macroLibraryStore";
export { compileMacroAssemblyV2ToUxml, type MacroAssemblyV2, type MacroPidLoopShorthand, type MacroScenarioShorthand } from "./macroToUxmlCompiler";
export {
  applyMacroOperationsToScene,
  applySingleMacroOperation,
  coalesceOperationIntoMacroAssembly,
  renameNodeIdInScene,
  resolveJointRefs,
  resolveNodeIdRef,
  resolveTimelineTarget,
  type MacroOpResolveContext,
  type MacroOperationsDocV1,
  type MacroPatchOperation,
} from "./operations";
export { buildSimMacroCatalogSummary, BUILTIN_SIM_MACROS } from "./sim/builtinSimMacros";
export { expandSimMacroInstances } from "./sim/simMacroEngine";
export * from "./sim/types";
export { buildOrthogonalSocketWaypointsMm, compileSocketRoutes, listRouteStrategies, registerRouteStrategy, type RouteKind, type RouteStrategyContext, type RouteStrategyFn, type SocketRouteInlineItem, type SocketRouteSpec } from "./socketRouter";
export {
  ARCHITECTURE_PACK, buildAllGeomMacroCatalogSummary, buildAllSimMacroCatalogSummary,
  clearInstalledUniversalPacks, compileDeclarativeRouteStrategy, compileUniversalPackToDomainPack,
  computePackFingerprint, ensureDomainPackLoaded, exportSceneAsUniversalPack, getAllPackGeomMacros,
  getAllPackSimMacros, getDeclarativeRouteMeta, getDefaultLinkForRouteKind, getDomainPack,
  getPackPresetById, getPackRegistryVersion, hydrateInstalledUniversalPacks, installUniversalPack,
  KIDS_STEM_PACK, listDomainPacks, listInstalledUniversalPacks, listLazyDomainPacks,
  listPackColormaps, listPackExporters, listPackPresets, listSocketCompatRules,
  loadInstalledUniversalPacks, matchSocketCompatRule, MECHANICAL_PACK, PROCESS_PIPING_PACK,
  registerDomainPack, registerLazyDomainPack, resolveSmartRouteKind, subscribePackRegistry,
  toggleUniversalPackEnabled, uninstallUniversalPack, unregisterDomainPack, validateUniversalPackV1,
  type DeclarativeExportTemplateSpec, type DeclarativeRouteProfileSpec, type DomainPack,
  type DomainPackV2, type LazyDomainPackMeta, type PackExportArtifact, type PackExporterDef,
  type PackNetworkTemplate, type PackPresetDef, type ScalarColormapDef, type ScalarColormapStop,
  type SocketCompatRuleSpec, type StoredUniversalPackRecord, type UniversalPackPresetSpec,
  type UniversalPackV1, type UniversalPackValidationIssue, type UniversalPackValidationResult,
} from "../packs";
