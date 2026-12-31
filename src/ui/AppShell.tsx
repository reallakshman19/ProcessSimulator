import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type DomainPackId, type LightingSpec } from "../contracts/ir";
import { triggerDownload } from "../export/canvasRecorder";
import {
  compileMacroAssembly, ensureDomainPackLoaded, getPackPresetById, getPackRegistryVersion,
  hydrateInstalledUniversalPacks, listDomainPacks, listLazyDomainPacks, listPackExporters,
  listPackPresets, listRouteStrategies, subscribePackRegistry, type RouteKind,
} from "../macros";
import { OverlaySvg } from "../overlay/OverlaySvg";
import { SceneCanvas } from "../render/SceneCanvas";
import { useSimulationRuntime } from "../runtime/useSimulationRuntime";
import { useStudioStore, type InspectorTab, type TransformMode } from "../state/store";
import { AiBlueprintPanel } from "./AiBlueprintPanel";
import { AuthorPanel } from "./AuthorPanel";
import { AutosaveBanner } from "./AutosaveBanner";
import { ExportVideoPanel } from "./ExportVideoPanel";
import { ImportPanel } from "./ImportPanel";
import { MaterialEditorPanel } from "./MaterialEditorPanel";
import { PackManagerModal } from "./PackManagerModal";
import { SimMonitorPanel } from "./SimMonitorPanel";
import { StoryboardPanel } from "./StoryboardPanel";
import { TelemetryPopover } from "./TelemetryPopover";
import { TimelineEditor } from "./TimelineEditor";
import { UniversalTableDrawer } from "./table/UniversalTableDrawer";
import { WhenThenRuleBuilder } from "./WhenThenRuleBuilder";

const TAB_LABELS: { id: InspectorTab; label: string }[] = [
  { id: "controls", label: "Ctrl" }, { id: "sim", label: "Sim" }, { id: "author", label: "Auth" },
  { id: "camera", label: "Cam" }, { id: "materials", label: "Mat" }, { id: "import", label: "Imp" },
  { id: "ai", label: "AI" }, { id: "export", label: "Exp" }, { id: "json", label: "JSON" },
];

export function AppShell() {
  const st = useStudioStore(), { scene, rawJson, issues, frame, backend } = st;
  const viewportRef = useRef<HTMLElement>(null);
  const [editorText, setEditorText] = useState("");
  const [packFilter, setPackFilter] = useState<DomainPackId | "all">("all");
  const [activePresetId, setActivePresetId] = useState("skid");
  const [loadingPackId, setLoadingPackId] = useState<string | null>(null);
  const [showPackMgr, setShowPackMgr] = useState(false);

  useSyncExternalStore(subscribePackRegistry, getPackRegistryVersion, getPackRegistryVersion);

  const packs = listDomainPacks("studio");
  const lazyPacks = listLazyDomainPacks("studio");
  const presets = listPackPresets("studio", packFilter);
  const packExporters = listPackExporters(scene?.domain_packs);

  useEffect(() => { void hydrateInstalledUniversalPacks(); }, []);

  const loadPresetById = (presetId: string) => {
    const pr = getPackPresetById(presetId);
    if (!pr) return;
    setActivePresetId(presetId);
    if (pr.kind === "macro") {
      const lib = useStudioStore.getState().userMacroLibrary;
      const res = compileMacroAssembly(pr.data, "m", lib.geom_macros, lib.sim_macros);
      if (res.ok) st.applyCompiledMacroScene(res.scene, res.sockets);
    } else {
      st.loadSceneObject(pr.data);
    }
  };

  const handleLoadLazyPack = async (packId: DomainPackId) => {
    setLoadingPackId(packId);
    try {
      const loaded = await ensureDomainPackLoaded(packId);
      if (loaded) {
        setPackFilter(loaded.id);
        const firstPreset = loaded.presets?.find((p) => p.audiences.includes("studio"));
        if (firstPreset) loadPresetById(firstPreset.id);
      }
    } finally {
      setLoadingPackId(null);
    }
  };

  const rt = useSimulationRuntime(() => loadPresetById("skid"));

  useEffect(() => { setEditorText(rawJson); }, [rawJson]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); st.undo(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); st.redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [st]);

  const params = frame?.params ?? (scene ? Object.fromEntries(scene.params.map((p) => [p.id, p.value])) : {});

  return (
    <div data-testid="studio-app-shell" className="flex h-full w-full flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-sky-400 tracking-wide">CutawayMotionStudio v0.22</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">{packs.length} packs</span>
          <span data-testid="engine-badge" className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${backend === "RUST_WASM" ? "bg-emerald-900/70 text-emerald-300" : "bg-amber-900/70 text-amber-300"}`}>ENGINE: {backend}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button data-testid="toggle-dynamic-table-btn" onClick={() => st.setShowDynamicTable(!st.showDynamicTable)} className={`rounded border px-2 py-1 text-[10.5px] font-semibold ${st.showDynamicTable ? "border-sky-400 bg-sky-800 text-white" : "border-slate-700 bg-slate-800 text-sky-300 hover:bg-slate-700"}`}>📊 Table</button>
          <button data-testid="open-pack-manager-btn" onClick={() => setShowPackMgr(true)} className="rounded border border-sky-500/60 bg-sky-950/70 px-2 py-1 text-[10.5px] font-semibold text-sky-200 hover:bg-sky-900">📦 Packs</button>
          <button data-testid="switch-to-architect-btn" onClick={() => st.setActiveShell("architect")} className="rounded border border-cyan-500/60 bg-cyan-950/70 px-2 py-1 text-[10.5px] font-semibold text-cyan-200 hover:bg-cyan-900">🏛️ Architect</button>
          <button data-testid="switch-to-kids-btn" onClick={() => st.setActiveShell("kids")} className="rounded border border-indigo-500/60 bg-indigo-950/70 px-2 py-1 text-[10.5px] font-semibold text-indigo-200 hover:bg-indigo-900">🧪 Kids Lab</button>
          <button data-testid="wire-mode-btn" onClick={() => st.setWireComposerMode(!st.wireComposerMode)} className={`rounded px-2 py-1 text-[10.5px] font-semibold border ${st.wireComposerMode ? "bg-emerald-700 border-emerald-300 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>🔌 {st.wireComposerMode ? "Wiring ON" : "Click-to-Wire"}</button>
          {st.wireComposerMode && (
            <select data-testid="wire-kind-select" value={st.wireRouteKind} onChange={(e) => st.setWireRouteKind(e.target.value as RouteKind)} className="rounded border border-emerald-600 bg-slate-900 px-1.5 py-1 text-[10.5px] font-mono text-emerald-200">
              {listRouteStrategies().map((rk) => <option key={rk} value={rk}>{rk}</option>)}
            </select>
          )}
          {(["translate", "rotate", "scale"] as TransformMode[]).map((m) => <button key={m} onClick={() => st.setTransformMode(m)} className={`rounded px-2 py-1 text-[10.5px] capitalize border ${st.transformMode === m ? "bg-sky-700 border-sky-400 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>{m}</button>)}
          <button data-testid="undo-btn" onClick={st.undo} disabled={!st.undoStack.length} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 disabled:opacity-40">↶</button>
          <button data-testid="redo-btn" onClick={st.redo} disabled={!st.redoStack.length} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 disabled:opacity-40">↷</button>
          <select data-testid="pack-filter-select" value={packFilter} onChange={(e) => setPackFilter(e.target.value as DomainPackId | "all")} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs">
            <option value="all">All Packs ({packs.length})</option>
            {packs.map((p) => <option key={p.id} value={p.id}>{p.icon ?? "📦"} {p.label}</option>)}
          </select>
          {lazyPacks.map((lp) => (
            <button key={lp.id} data-testid={`load-lazy-pack-${lp.id}`} disabled={loadingPackId === lp.id} onClick={() => void handleLoadLazyPack(lp.id)} className="rounded border border-emerald-500/60 bg-emerald-950/70 px-2 py-1 text-[10.5px] font-semibold text-emerald-200 hover:bg-emerald-900 disabled:opacity-50">
              {loadingPackId === lp.id ? "Loading…" : `+ ${lp.icon ?? "📦"} ${lp.label.split(" ")[0]}`}
            </button>
          ))}
          <select data-testid="preset-select" className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs max-w-56" value={presets.some((p) => p.id === activePresetId) ? activePresetId : (presets[0]?.id ?? "")} onChange={(e) => loadPresetById(e.target.value)}>
            {presets.map((pr) => <option key={pr.id} value={pr.id}>{pr.icon ? `${pr.icon} ` : ""}{pr.label}</option>)}
          </select>
          <button onClick={() => { if (!scene) return; triggerDownload(new Blob([JSON.stringify(scene, null, 2)], { type: "application/json" }), `${scene.scene_id}.scene.json`); }} className="rounded border border-slate-700 bg-slate-800 px-2 py-1">Export IR</button>
        </div>
      </header>
      <AutosaveBanner shell="studio" />
      <PackManagerModal open={showPackMgr} onClose={() => setShowPackMgr(false)} audience="studio" onSelectPreset={(pid) => { setPackFilter("all"); loadPresetById(pid); }} />
      <div className="flex min-h-0 flex-1">
        <main ref={viewportRef} className="relative min-w-0 flex-1 overflow-hidden">
          <SceneCanvas slabRef={rt.slabRef} nodeSlabRef={rt.nodeSlabRef} nodeSlotIdsRef={rt.nodeSlotIdsRef} frameRef={rt.frameRef} cameraPoseRef={rt.cameraPoseRef} />
          <OverlaySvg />
          <TelemetryPopover onSetParamOverride={rt.setParamOverride} />
          {scene && <div className="pointer-events-none absolute left-3 top-3 rounded bg-slate-900/80 px-2.5 py-1.5 text-[10px] text-slate-300 border border-slate-800"><div data-testid="hud-scene-title" className="font-semibold text-slate-100">{scene.title}</div><div>{scene.scope_notice}</div></div>}
          {st.wireStatusMsg && <div data-testid="wire-status-banner" className="pointer-events-none absolute left-3 bottom-3 rounded-lg border border-emerald-500/60 bg-emerald-950/85 px-3 py-1.5 text-[11px] font-medium text-emerald-200 shadow-lg">🔌 {st.wireStatusMsg}</div>}
        </main>
        <aside className="flex w-84 flex-col border-l border-slate-800 bg-slate-900 text-xs">
          <div className="grid grid-cols-9 border-b border-slate-800 text-[8.5px] font-semibold">{TAB_LABELS.map((t) => <button key={t.id} data-testid={`tab-${t.id}`} onClick={() => st.setInspectorTab(t.id)} className={`py-2 uppercase ${st.inspectorTab === t.id ? "border-b-2 border-sky-400 text-sky-300 bg-slate-800/50" : "text-slate-400"}`}>{t.label}</button>)}</div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {st.inspectorTab === "controls" && scene && (
              <>
                <div className="space-y-2 border-b border-slate-800 pb-3">
                  <div className="flex justify-between"><span>Camera Mode</span><button onClick={() => st.setCameraMode(st.cameraMode === "orbit" ? "authored" : "orbit")} className="rounded bg-slate-800 px-2 py-1 text-sky-300 border border-slate-700">{st.cameraMode === "orbit" ? "3D Orbit" : "Tour"}</button></div>
                  <div className="flex justify-between"><span>3D Socket Gizmos</span><input type="checkbox" checked={st.showSocketGizmos} onChange={(e) => st.setShowSocketGizmos(e.target.checked)} /></div>
                  <div className="flex justify-between"><span>3D Joint &amp; Pivot Gizmos</span><input type="checkbox" checked={st.showJointGizmos} onChange={(e) => st.setShowJointGizmos(e.target.checked)} /></div>
                  <div className="flex justify-between"><span>Labels &amp; Gauges</span><input type="checkbox" checked={st.showLabels} onChange={(e) => st.setShowLabels(e.target.checked)} /></div>
                  <div className="flex justify-between"><span>Procedural Audio</span><input type="checkbox" checked={st.audioEnabled} onChange={(e) => { st.setAudioEnabled(e.target.checked); if (e.target.checked) rt.audioRef.current.unlock(); else rt.audioRef.current.muteAll(); }} /></div>
                  <div><div className="flex justify-between"><span>Cutaway Offset</span><span className="font-mono text-sky-300">{st.cutawayOffset.toFixed(2)}</span></div><input type="range" min={-2.5} max={2.5} step={0.05} value={st.cutawayOffset} onChange={(e) => st.setCutawayOffset(parseFloat(e.target.value))} className="w-full accent-sky-400" /></div>
                  <div><div className="flex justify-between"><span>Explode</span><span className="font-mono text-amber-300">{Math.round((st.explodeOverride ?? frame?.explode_factor ?? 0) * 100)}%</span></div><input data-testid="explode-slider" type="range" min={0} max={1} step={0.02} value={st.explodeOverride ?? frame?.explode_factor ?? 0} onChange={(e) => st.setExplodeOverride(parseFloat(e.target.value))} className="w-full accent-amber-400" /></div>
                  <div className="rounded border border-slate-800 bg-slate-950/70 p-2 space-y-1.5">
                    <div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase text-cyan-300">Section Cutaway</span><select data-testid="cutaway-mode-select" value={scene.cutaway.mode ?? "plane"} onChange={(e) => { const mode = e.target.value as "plane" | "box"; st.updateCutaway(mode === "box" ? { enabled: true, mode, box_min: scene.cutaway.box_min ?? [-6, -2, -5], box_max: scene.cutaway.box_max ?? [6, 9, 2.5] } : { mode }); }} className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px]"><option value="plane">Single Plane</option><option value="box">6-Plane Box</option></select></div>
                    {scene.cutaway.mode === "box" && scene.cutaway.box_max && (<div className="space-y-1"><div className="flex justify-between text-[10px]"><span>Box Z-Max</span><span className="font-mono text-cyan-300">{scene.cutaway.box_max[2].toFixed(2)}</span></div><input type="range" min={-4} max={8} step={0.1} value={scene.cutaway.box_max[2]} onChange={(e) => { const bm = scene.cutaway.box_max ?? [6, 9, 2.5]; st.updateCutaway({ box_max: [bm[0], bm[1], parseFloat(e.target.value)] }); }} className="w-full accent-cyan-400" /></div>)}
                    <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-800"><span>Slice Layers</span><div className="flex gap-1.5">{([[CLIP_MASK_SHELL_WALLS, "Walls"], [CLIP_MASK_STRUCTURE, "Struct"], [CLIP_MASK_MEP, "MEP"]] as const).map(([bit, lbl]) => { const curMask = scene.cutaway.affect_mask ?? CLIP_MASK_ALL, on = (curMask & bit) !== 0; return <label key={lbl} className="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" checked={on} onChange={() => st.updateCutaway({ affect_mask: on ? (curMask & ~bit) : (curMask | bit) })} /><span>{lbl}</span></label>; })}</div></div>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-950/70 p-2 space-y-1.5">
                    <div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase text-amber-300">Look-Dev &amp; Sun</span><select data-testid="lighting-preset-select" value={scene.lighting?.preset ?? "studio"} onChange={(e) => st.updateLighting({ preset: e.target.value as LightingSpec["preset"] })} className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px]"><option value="studio">Studio</option><option value="daylight">Daylight Sun</option><option value="blueprint">Blueprint</option></select></div>
                    {scene.lighting?.preset === "daylight" && (
                      <div className="space-y-1">
                        <div><div className="flex justify-between text-[10px]"><span>Sun Azimuth</span><span className="font-mono text-amber-300">{Math.round(frame?.sun_azimuth_deg ?? scene.lighting?.sun_azimuth_deg ?? 42)}°</span></div><input type="range" min={0} max={360} step={2} value={scene.lighting?.sun_azimuth_deg ?? 42} onChange={(e) => st.updateLighting({ sun_azimuth_deg: parseFloat(e.target.value) })} className="w-full accent-amber-400" /></div>
                        <div><div className="flex justify-between text-[10px]"><span>Sun Elevation</span><span className="font-mono text-amber-300">{Math.round(frame?.sun_elevation_deg ?? scene.lighting?.sun_elevation_deg ?? 52)}°</span></div><input type="range" min={0} max={89} step={1} value={scene.lighting?.sun_elevation_deg ?? 52} onChange={(e) => st.updateLighting({ sun_elevation_deg: parseFloat(e.target.value) })} className="w-full accent-amber-400" /></div>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-1 text-[10px]"><label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={Boolean(scene.lighting?.clay_mode)} onChange={(e) => st.updateLighting({ clay_mode: e.target.checked })} /><span>Clay</span></label><label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={Boolean(scene.lighting?.crease_edges)} onChange={(e) => st.updateLighting({ crease_edges: e.target.checked })} /><span>Edges</span></label><label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={scene.lighting?.shadows !== false} onChange={(e) => st.updateLighting({ shadows: e.target.checked })} /><span>Shadows</span></label></div>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between"><span className="font-semibold text-slate-300 uppercase text-[10px]">Simulation Parameters</span><button onClick={() => st.openDynamicTable("params")} className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] text-sky-300 hover:bg-slate-700">Table</button></div>
                  {scene.params.map((p) => {
                    const val = params[p.id] ?? p.value;
                    if (p.control === "toggle") return <div key={p.id} className="flex justify-between rounded bg-slate-800/60 px-2.5 py-2"><span>{p.label}</span><input type="checkbox" checked={val >= 0.5} onChange={(e) => rt.setParamOverride(p.id, e.target.checked ? 1 : 0)} /></div>;
                    if (p.control === "readonly") return <div key={p.id} className="flex justify-between rounded bg-slate-950/60 px-2.5 py-1.5 font-mono"><span className="text-slate-400">{p.label}</span><span className="text-emerald-300">{val.toFixed(2)} {p.unit}</span></div>;
                    return <div key={p.id}><div className="flex justify-between"><span>{p.label}</span><span className="font-mono text-sky-300">{val.toFixed(2)} {p.unit}</span></div><input type="range" min={p.min} max={p.max} step={p.step ?? (p.max - p.min) / 100} value={val} onChange={(e) => rt.setParamOverride(p.id, parseFloat(e.target.value))} className="w-full accent-sky-400" /></div>;
                  })}
                </div>
              </>
            )}
            {st.inspectorTab === "sim" && scene && (
              <>
                <SimMonitorPanel scene={scene} frame={frame} onApplyScenario={rt.applyScenario} onResetOverrides={rt.reset} />
                {packExporters.length > 0 && (
                  <div className="rounded border border-emerald-800/60 bg-emerald-950/20 p-2 space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase text-emerald-300">Pack Data Exports</div>
                    {packExporters.map((ex) => (
                      <button key={ex.id} onClick={() => { const art = ex.exportScene(scene, frame); triggerDownload(new Blob([art.content], { type: art.mimeType }), art.filename); }} className="w-full rounded border border-emerald-700/60 bg-slate-900 py-1 text-[10.5px] font-medium text-emerald-200 hover:bg-emerald-900/40">
                        ⬇ {ex.label} (.{ex.extension})
                      </button>
                    ))}
                  </div>
                )}
                <WhenThenRuleBuilder scene={scene} />
              </>
            )}
            {st.inspectorTab === "author" && <AuthorPanel />}
            {st.inspectorTab === "camera" && <StoryboardPanel onSeek={rt.seek} cameraPoseRef={rt.cameraPoseRef} />}
            {st.inspectorTab === "materials" && <MaterialEditorPanel />}
            {st.inspectorTab === "import" && <ImportPanel />}
            {st.inspectorTab === "ai" && <AiBlueprintPanel />}
            {st.inspectorTab === "export" && <ExportVideoPanel viewportRef={viewportRef} audioRef={rt.audioRef} onResetAndPlay={rt.resetAndPlay} beginExport={rt.beginExport} />}
            {st.inspectorTab === "json" && <div className="flex h-full flex-col gap-2">{issues.length > 0 && <div data-testid="json-validation-errors" className="rounded border border-red-500/60 bg-red-950/60 p-2 text-[10px] text-red-200">{issues.map((it, i) => <div key={i}><strong>{it.path}:</strong> {it.message}</div>)}</div>}<textarea data-testid="json-ir-textarea" value={editorText} onChange={(e) => setEditorText(e.target.value)} className="h-80 w-full rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[10px]" spellCheck={false} /><button data-testid="apply-json-btn" onClick={() => st.loadSceneJson(editorText)} className="rounded bg-sky-600 py-1.5 font-semibold text-white">Validate &amp; Apply IR</button></div>}
          </div>
        </aside>
      </div>
      {st.showDynamicTable && <UniversalTableDrawer onApplyScenario={rt.applyScenario} />}
      {st.showTimelineEditor && <TimelineEditor onSeek={rt.seek} cameraPoseRef={rt.cameraPoseRef} />}
      <footer className="flex items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2 text-xs">
        <button onClick={() => st.setPlaying(!st.playing)} className="rounded bg-sky-600 px-3 py-1 font-semibold text-white">{st.playing ? "Pause" : "Play"}</button>
        <button onClick={() => rt.reset()} className="rounded bg-slate-800 px-2 py-1 border border-slate-700">Reset</button>
        <button onClick={() => st.setShowTimelineEditor(!st.showTimelineEditor)} className="rounded bg-slate-800 px-2 py-1 border border-slate-700">Tracks</button>
        <button onClick={() => st.setShowDynamicTable(!st.showDynamicTable)} className="rounded bg-slate-800 px-2 py-1 border border-slate-700 text-sky-300">Table</button>
        <input type="range" min={0} max={scene?.solver.duration_s ?? 10} step={0.05} value={frame?.sim_time_s ?? 0} onChange={(e) => rt.seek(parseFloat(e.target.value))} className="flex-1 accent-sky-400" />
        <span className="font-mono text-[11px] w-24 text-right">{(frame?.sim_time_s ?? 0).toFixed(2)}s / {(scene?.solver.duration_s ?? 0).toFixed(1)}s</span>
        <span className="font-mono text-[10px] text-slate-400 w-16 text-right">{frame?.particle_active_count ?? 0} ptcl</span>
      </footer>
    </div>
  );
}
