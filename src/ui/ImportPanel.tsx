import { PairedImport } from "./PairedImport";
import { useState } from "react";
import type { LengthUnit, NodeSpec, Vec3 } from "../contracts/ir";
import {
  assetRegistry, DEFAULT_UXML_LAYERS, importCadOrMeshFile, probeLocalOcct, registerLocalOcctFiles,
  type DxfImportMode, type ImportDiagnostic, type ImportResult, type OcctStatus, type UxmlImportLayers,
} from "../import";
import { compileOrApplyMacroJson, type MacroAssemblyCompileResult } from "../macros";
import { useStudioStore } from "../state/store";

function computeAutoFrameCamera(nodes: NodeSpec[]): { position: Vec3; target: Vec3 } {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const push = (p: Vec3) => {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
  };
  for (const n of nodes) {
    if (n.kind === "tube" && Array.isArray(n.geom?.points)) {
      for (const pt of n.geom.points as Vec3[]) push(pt);
    } else if (n.kind !== "group") {
      push(n.position);
    }
  }
  if (!Number.isFinite(minX)) return { position: [6, 4, 10], target: [0, 0.5, 0] };
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  const span = Math.max(2.5, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
  return {
    target: [Math.round(cx * 100) / 100, Math.round(cy * 100) / 100, Math.round(cz * 100) / 100],
    position: [Math.round((cx + span * 0.85) * 100) / 100, Math.round((cy + span * 0.55) * 100) / 100, Math.round((cz + span * 1.15) * 100) / 100],
  };
}

export function ImportPanel() {
  const { scene, userMacroLibrary, registerImportedAsset, registerImportedSubtree, applyCompiledMacroScene, loadSceneObject, setPlaying } = useStudioStore();
  const [unitOverride, setUnitOverride] = useState<LengthUnit | "">(""), [useLocalOcct, setUseLocalOcct] = useState(true), [occtStatus, setOcctStatus] = useState<OcctStatus | null>(null);
  const [occtJsFile, setOcctJsFile] = useState<File | null>(null), [occtWasmFile, setOcctWasmFile] = useState<File | null>(null);
  const [uxmlLayers, setUxmlLayers] = useState<UxmlImportLayers>({ ...DEFAULT_UXML_LAYERS }), [dxfMode, setDxfMode] = useState<DxfImportMode>("floorplan_3d");
  const [wallHeight, setWallHeight] = useState(3.0), [wallThickness, setWallThickness] = useState(0.22), [slabThickness, setSlabThickness] = useState(0.24), [autoFloorLift, setAutoFloorLift] = useState(true);
  const [replaceNodes, setReplaceNodes] = useState(false), [autoFrameCam, setAutoFrameCam] = useState(true);
  const [pendingFile, setPendingFile] = useState<File | null>(null), [diags, setDiags] = useState<ImportDiagnostic[]>([]), [needsUnit, setNeedsUnit] = useState(false), [lastOk, setLastOk] = useState<Extract<ImportResult, { ok: true }> | null>(null);
  const [pendingJsonRes, setPendingJsonRes] = useState<Extract<MacroAssemblyCompileResult, { ok: true }> | null>(null);
  const [pendingJsonLabel, setPendingJsonLabel] = useState("");
  if (!scene) return null;

  const runImport = async (file: File, explicitUnit: LengthUnit | "", layerCfg = uxmlLayers, modeOverride = dxfMode, fpDims = { wallHeight, wallThickness, slabThickness }, floorLiftFlag = autoFloorLift) => {
    setPendingFile(file); setLastOk(null); setPendingJsonRes(null); setPendingJsonLabel("");
    if (/\.json$/i.test(file.name)) {
      try {
        const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
        const res = compileOrApplyMacroJson(parsed, scene, scene.units.length, userMacroLibrary.geom_macros, userMacroLibrary.sim_macros);
        setDiags(res.diagnostics);
        setNeedsUnit(false);
        if (res.ok) {
          setPendingJsonRes(res);
          const sv = String(parsed.schema_version ?? (parsed.model ? "pipeline" : "json"));
          setPendingJsonLabel(sv === "macro-operations-v1" ? `Apply Ops Patch (${file.name})` : `Load Model / Scene (${file.name})`);
        }
      } catch (e) {
        setDiags([{ severity: "error", code: "JSON_PARSE", message: String(e) }]);
      }
      return;
    }
    const res = await importCadOrMeshFile(file, { targetSceneUnit: scene.units.length, explicitUnitOverride: explicitUnit || undefined, useLocalOcct, occtParams: { linearDeflection: 0.001, angularDeflection: 0.5, runtimeBaseUrl: "./occt/" }, uxmlLayers: layerCfg, dxfMode: modeOverride, dxfFloorplan: fpDims, ifcOptions: { autoFloorLiftJoint: floorLiftFlag, autoInstanceColumns: true } });
    setDiags(res.diagnostics); if (!res.ok) { setNeedsUnit(Boolean(res.needsUnitOverride)); return; } setNeedsUnit(false); setLastOk(res);
  };
  const toggleLayer = (k: keyof UxmlImportLayers) => { const next = { ...uxmlLayers, [k]: !uxmlLayers[k] }; setUxmlLayers(next); if (pendingFile && /\.(uxml|xml)$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, next); };
  const showImportIssues = () => setDiags(useStudioStore.getState().issues.map(issue => ({
    severity: "error", code: "IMPORT_REJECTED", message: issue.path + " " + issue.message,
  })));
  const attach = () => {
    if (pendingJsonRes) { applyCompiledMacroScene(pendingJsonRes.scene, pendingJsonRes.sockets); setPendingJsonRes(null); return; }
    if (!lastOk) return;
    if (lastOk.subtree) {
      if (lastOk.subtree.fullScene) {
        const loaded = JSON.parse(JSON.stringify(lastOk.subtree.fullScene));
        if (autoFrameCam && !loaded.storyboard?.length) {
          const cam = computeAutoFrameCamera(loaded.nodes);
          loaded.camera = { ...loaded.camera, position: cam.position, target: cam.target };
        }
        if (!loadSceneObject(loaded)) { showImportIssues(); return; }
        setPlaying(true);
        return;
      }
      const cam = autoFrameCam ? computeAutoFrameCamera(lastOk.subtree.nodes) : undefined;
      if (!registerImportedSubtree(lastOk.asset, lastOk.subtree, replaceNodes, cam)) { showImportIssues(); return; }
      if (lastOk.subtree.sim_network || lastOk.subtree.rules?.length) setPlaying(true);
      return;
    }
    if (lastOk.geometry) { assetRegistry.set(lastOk.geometry); const c: Vec3 = [(lastOk.geometry.bboxMin[0] + lastOk.geometry.bboxMax[0]) * 0.5, (lastOk.geometry.bboxMin[1] + lastOk.geometry.bboxMax[1]) * 0.5, (lastOk.geometry.bboxMin[2] + lastOk.geometry.bboxMax[2]) * 0.5]; registerImportedAsset(lastOk.asset, c); }
  };
  return (
    <div className="space-y-3 text-xs">
      <PairedImport />
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void runImport(f, unitOverride); }}
        className="rounded border border-slate-800 bg-slate-950/70 p-2.5 space-y-2"
      >
        <div className="text-[10px] font-semibold uppercase text-sky-400">Import CAD / BIM / Mesh / JSON</div>
        <div className="text-[10px] text-slate-400">Supports <span className="font-mono text-slate-200">.ifc, .dxf, .uxml, .glb, .step, .json</span> &amp; <span className="text-cyan-300">UXML-STUDIO-FULL</span></div>
        <input data-testid="import-file-input" type="file" accept=".ifc,.dxf,.uxml,.xml,.glb,.gltf,.step,.stp,.json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void runImport(f, unitOverride); }} className="w-full text-[10px]" />
        <div className="flex items-center justify-between gap-2 text-[10px]"><span className="text-slate-400">Unit Override</span><select data-testid="import-unit-override" value={unitOverride} onChange={(e) => { const u = e.target.value as LengthUnit | ""; setUnitOverride(u); if (pendingFile) void runImport(pendingFile, u); }} className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono"><option value="">Auto (Fail-Closed)</option><option value="mm">mm</option><option value="cm">cm</option><option value="m">m</option><option value="in">in</option><option value="ft">ft</option></select></div>
        {needsUnit && <div className="rounded border border-amber-600/70 bg-amber-950/50 p-1.5 text-[10px] text-amber-200">Unitless file blocked (fail-closed). Pick a Unit Override above to retry.</div>}
      </div>
      <details className="rounded border border-cyan-800/60 bg-slate-950/70 p-2 space-y-2" open>
        <summary className="cursor-pointer text-[10px] uppercase font-semibold text-cyan-300">DXF Floorplan &amp; IFC BIM Options</summary>
        <div className="space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between"><span>DXF Mode</span><select data-testid="dxf-mode-select" value={dxfMode} onChange={(e) => { const m = e.target.value as DxfImportMode; setDxfMode(m); if (pendingFile && /\.dxf$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, uxmlLayers, m); }} className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono"><option value="floorplan_3d">3D Floorplan Extrude</option><option value="wireframe">2D Wireframe</option></select></div>
          {dxfMode === "floorplan_3d" && (<div className="grid grid-cols-3 gap-1 pt-1"><label className="space-y-0.5"><span className="text-[9px] text-slate-400">Wall H ({scene.units.length})</span><input type="number" step={0.1} value={wallHeight} onChange={(e) => { const v = parseFloat(e.target.value) || 3.0; setWallHeight(v); if (pendingFile && /\.dxf$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, uxmlLayers, dxfMode, { wallHeight: v, wallThickness, slabThickness }); }} className="w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label><label className="space-y-0.5"><span className="text-[9px] text-slate-400">Wall T ({scene.units.length})</span><input type="number" step={0.02} value={wallThickness} onChange={(e) => { const v = parseFloat(e.target.value) || 0.22; setWallThickness(v); if (pendingFile && /\.dxf$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, uxmlLayers, dxfMode, { wallHeight, wallThickness: v, slabThickness }); }} className="w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label><label className="space-y-0.5"><span className="text-[9px] text-slate-400">Slab T ({scene.units.length})</span><input type="number" step={0.02} value={slabThickness} onChange={(e) => { const v = parseFloat(e.target.value) || 0.24; setSlabThickness(v); if (pendingFile && /\.dxf$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, uxmlLayers, dxfMode, { wallHeight, wallThickness, slabThickness: v }); }} className="w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label></div>)}
          <label className="flex items-center justify-between pt-1 border-t border-slate-800"><span>IFC Auto Floor-Lift Explode</span><input type="checkbox" checked={autoFloorLift} onChange={(e) => { setAutoFloorLift(e.target.checked); if (pendingFile && /\.ifc$/i.test(pendingFile.name)) void runImport(pendingFile, unitOverride, uxmlLayers, dxfMode, { wallHeight, wallThickness, slabThickness }, e.target.checked); }} /></label>
          <label className="flex justify-between"><span>Replace Scene on Attach</span><input type="checkbox" checked={replaceNodes} onChange={(e) => setReplaceNodes(e.target.checked)} /></label>
          <label className="flex justify-between"><span>Auto-frame Camera</span><input type="checkbox" checked={autoFrameCam} onChange={(e) => setAutoFrameCam(e.target.checked)} /></label>
        </div>
      </details>
      <details className="rounded border border-slate-800 bg-slate-950/60 p-2"><summary className="cursor-pointer text-[10px] uppercase font-semibold">UXML Piping Layers</summary><div className="mt-1.5 grid grid-cols-2 gap-1 text-[10px]"><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.pipesAndElbows} onChange={() => toggleLayer("pipesAndElbows")} /> Pipes/Elbows</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.fittings} onChange={() => toggleLayer("fittings")} /> Fittings</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.valves} onChange={() => toggleLayer("valves")} /> Valves</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.supports} onChange={() => toggleLayer("supports")} /> Supports</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.equipment} onChange={() => toggleLayer("equipment")} /> Equipment</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.unknownProxies} onChange={() => toggleLayer("unknownProxies")} /> Proxies</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.insulationCladding !== false} onChange={() => toggleLayer("insulationCladding")} /> Insulation</label><label className="flex items-center gap-1"><input type="checkbox" checked={uxmlLayers.autoSynthesizeSim !== false} onChange={() => toggleLayer("autoSynthesizeSim")} /> Auto Thermal Sim</label></div></details>
      <details onToggle={e=>{
        if (e.currentTarget.open && !occtStatus) void probeLocalOcct("./occt/").then(setOcctStatus);
      }} className="rounded border border-slate-800 bg-slate-950/60 p-2"><summary className="flex justify-between cursor-pointer"><span className="text-[10px] uppercase font-semibold">Local OCCT STEP</span><span className="font-mono text-[9.5px] text-slate-400">{!occtStatus ? "UNCHECKED" : occtStatus.available ? "READY" : "FALLBACK"}</span></summary><div className="mt-1.5 space-y-1 text-[10px]"><label className="flex items-center gap-1"><input type="checkbox" checked={useLocalOcct} onChange={(e) => setUseLocalOcct(e.target.checked)} /> Use local OCCT</label>{!occtStatus?.available && (<><input type="file" accept=".js" onChange={(e) => setOcctJsFile(e.target.files?.[0] ?? null)} /><input type="file" accept=".wasm" onChange={(e) => setOcctWasmFile(e.target.files?.[0] ?? null)} /><button onClick={() => { if (occtJsFile && occtWasmFile) { registerLocalOcctFiles(occtJsFile, occtWasmFile); void probeLocalOcct("./occt/").then(setOcctStatus); } }} className="w-full rounded bg-slate-800 py-1 text-sky-300">Register OCCT</button></>)}</div></details>
      {diags.length > 0 && <div data-testid="import-diagnostics" className="space-y-1">{diags.map((d, i) => <div key={i} className={`rounded border px-2 py-1 text-[10px] ${d.severity === "error" ? "border-red-500/60 bg-red-950/60 text-red-200" : d.severity === "warn" ? "border-amber-500/60 bg-amber-950/50 text-amber-200" : "border-emerald-600/50 bg-emerald-950/40 text-emerald-200"}`}><strong className="font-mono">{d.code}:</strong> {d.message}</div>)}</div>}
      {pendingJsonRes && <div data-testid="import-json-ready-card" className="rounded border border-emerald-700 bg-slate-950/80 p-2 space-y-1.5"><div className="font-semibold text-emerald-300 truncate">{pendingJsonLabel}</div><div className="text-[10px] font-mono">{pendingJsonRes.scene.nodes.length} nodes • {pendingJsonRes.scene.rules.length} rules • {pendingJsonRes.scene.timeline.tracks.length} tracks</div><button data-testid="attach-json-btn" onClick={attach} className="w-full rounded bg-emerald-600 py-1.5 font-semibold text-white">{pendingJsonLabel}</button></div>}
      {lastOk && <div data-testid="import-ready-card" className="rounded border border-sky-700 bg-slate-950/80 p-2 space-y-1.5"><div className="font-semibold text-sky-300 truncate">{lastOk.subtree?.fullScene ? `Dedicated UXML-STUDIO-FULL (${lastOk.asset.source_filename})` : lastOk.asset.source_filename}</div><div className="text-[10px] font-mono">Unit: {lastOk.asset.source_unit} • {lastOk.asset.tessellation_status}</div>{lastOk.subtree && (<>{lastOk.subtree.sim_network && <div className="font-mono text-[9.5px] text-cyan-300">Live Sim: {lastOk.subtree.sim_network.compartments.length} compartments, {lastOk.subtree.sim_network.links.length} links</div>}<div data-testid="uxml-entity-breakdown" className="font-mono text-[9.5px] text-emerald-300">{Object.entries(lastOk.subtree.entityCounts).map(([k, v]) => `${k}:${v}`).join(" • ")}</div></>)}<button data-testid="attach-asset-btn" onClick={attach} className="w-full rounded bg-emerald-600 py-1.5 font-semibold text-white">{lastOk.subtree?.fullScene ? "🚀 Load Full UXML Scene & Simulate" : lastOk.subtree ? `Attach Subtree (${lastOk.subtree.nodes.length} nodes)` : "Attach as Scene Node"}</button></div>}
    </div>
  );
}
