export {
  applyMacroOperationsToScene,
  applySingleMacroOperation,
  buildAllGeomMacroCatalogSummary,
  buildAllSimMacroCatalogSummary,
  buildDualMacroAiPrompt,
  buildMacroChatRepairPrompt,
  buildMacroChatToUxmlPrompt,
  buildStage1ModelAiPrompt,
  buildStage2DirectorAiPrompt,
  clearInstalledUniversalPacks,
  compileMacroAssembly,
  compileMacroAssemblyV2ToUxml,
  compileOrApplyMacroJson,
  compileSocketRoutes,
  ensureDomainPackLoaded,
  evalMathExpr,
  evalTable1D,
  EXAMPLE_MACRO_ASSEMBLIES,
  exportSceneAsUniversalPack,
  extractJsonPayload,
  getAllPackGeomMacros,
  getAllPackSimMacros,
  getDefaultLinkForRouteKind,
  getDomainPack,
  getPackPresetById,
  hydrateInstalledUniversalPacks,
  installUniversalPack,
  KIDS_STEM_PACK,
  listDomainPacks,
  listInstalledUniversalPacks,
  listLazyDomainPacks,
  listPackColormaps,
  listPackExporters,
  listPackPresets,
  listRouteStrategies,
  preflightAndDryRunMacroJson,
  registerDomainPack,
  registerLazyDomainPack,
  registerRouteStrategy,
  resolveSmartRouteKind,
  subscribePackRegistry,
  toggleUniversalPackEnabled,
  TWO_STAGE_BENCHMARKS,
  uninstallUniversalPack,
  unregisterDomainPack,
  validateMacroPackJson,
  validateUniversalPackV1,
  type UniversalPackV1,
  buildImageToMacroPrompt,
  buildUxmlOverlayPrompt,
} from "./macros";
export { buildUniversalPackAiPrompt } from "./packs/universalPackAiPrompt";
export {
  classifyDxfLayerRole, importDxf, importIfc, importUxml, metadataRegistry, parseUxmlXml,
  sceneIrToUxml, synthesizeArchThermalZones, synthesizeUxmlPipingSim,
  extractUxmlTopologyDigest, mergeUxmlSimOverlay, type UxmlSimOverlayV1,
} from "./import";
export { MinimalMp4Muxer } from "./export/minimalMp4Muxer";
export { verifySceneForExport } from "./export/sceneVerifyCheck";
export {
  CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE,
  encodeRevealAxis, NODE_SLAB_STRIDE, packNodeSlabFlags, unpackNodeSlabFlags,
} from "./contracts/ir";
export { validateSceneIr } from "./contracts/validate";
export {
  BUILTIN_COLORMAPS, hexToRgb01, resolveColormapDef, sampleColormapStops, sampleScalarFieldRgb,
} from "./render/shaders/colormapUtils";
export { FLOW_TUBE_FRAGMENT } from "./render/shaders/flowTubeShader";
export { isNodeClippedByCutaway } from "./render/shaders/hardSurfaceVisualHook";
export { getAudienceShell, listAudienceShells } from "./shells";
export { SimNetworkRuntime } from "./sim/simNetwork";
export { solveCrankSlider2D, solveIk2Bone2D, TsFallbackEngine } from "./sim/tsFallbackEngine";
export {
  clearAutosaveSnapshot, createDebouncedAutosaver, loadAutosaveSnapshot,
  parseAndValidateAutosave, saveAutosaveSnapshot,
} from "./state/autosaveStore";
export { useStudioStore } from "./state/store";
