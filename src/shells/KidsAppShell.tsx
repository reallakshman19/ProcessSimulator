import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CanvasVideoRecorder, triggerDownload } from "../export/canvasRecorder";
import {
  compileMacroAssembly, ensureDomainPackLoaded, getAllPackGeomMacros, getPackPresetById,
  getPackRegistryVersion, hydrateInstalledUniversalPacks, listLazyDomainPacks, listPackExporters,
  listPackPresets, subscribePackRegistry, type RouteKind,
} from "../macros";
import { OverlaySvg } from "../overlay/OverlaySvg";
import { SceneCanvas } from "../render/SceneCanvas";
import { useSimulationRuntime } from "../runtime/useSimulationRuntime";
import { useStudioStore } from "../state/store";
import { AutosaveBanner } from "../ui/AutosaveBanner";
import { PackManagerModal } from "../ui/PackManagerModal";
import { SimMonitorPanel } from "../ui/SimMonitorPanel";
import { TelemetryPopover } from "../ui/TelemetryPopover";
import { WhenThenRuleBuilder } from "../ui/WhenThenRuleBuilder";

export function KidsAppShell() {
  const st = useStudioStore();
  const { scene, frame } = st;
  const viewportRef = useRef<HTMLElement>(null);
  const recorderRef = useRef<CanvasVideoRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [showPackMgr, setShowPackMgr] = useState(false);
  const [activeProj, setActiveProj] = useState("kids_dc_circuit");

  useSyncExternalStore(subscribePackRegistry, getPackRegistryVersion, getPackRegistryVersion);
  useEffect(() => {
    void hydrateInstalledUniversalPacks();
    return () => {
      if (recorderRef.current?.isRecording) {
        void recorderRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const kidsPresets = listPackPresets("kids");
  const kidsLazyPacks = listLazyDomainPacks("kids");
  const kidsBlocks = getAllPackGeomMacros("kids");
  const cardExporter = listPackExporters(["kids-stem"]).find((e) => e.id === "kids_science_card_html");

  const loadProject = (projId: string) => {
    const pr = getPackPresetById(projId) ?? kidsPresets[0];
    if (!pr) return;
    setActiveProj(pr.id);
    if (pr.kind === "macro") {
      const lib = useStudioStore.getState().userMacroLibrary;
      const res = compileMacroAssembly(pr.data, "m", lib.geom_macros, lib.sim_macros);
      if (res.ok) st.applyCompiledMacroScene(res.scene, res.sockets);
    } else {
      st.loadSceneObject(pr.data);
    }
    st.setPlaying(true);
  };

  const rt = useSimulationRuntime(() => loadProject("kids_dc_circuit"));
  const params = frame?.params ?? (scene ? Object.fromEntries(scene.params.map((p) => [p.id, p.value])) : {});

  const toggleRecord = async () => {
    if (recording && recorderRef.current) {
      const art = await recorderRef.current.stop();
      triggerDownload(art.blob, `${scene?.scene_id ?? "science_project"}_${art.fps}fps.${art.extension}`);
      recorderRef.current = null;
      setRecording(false);
      return;
    }
    const canvas = viewportRef.current?.querySelector("canvas") ?? null;
    const svg = viewportRef.current?.querySelector("svg") ?? null;
    if (!canvas) return;
    try {
      const rec = new CanvasVideoRecorder();
      rec.start(canvas, svg, { container: "auto", fps: 30, videoBitsPerSecond: 6_000_000, includeSvgOverlay: true, audioStream: null });
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      recorderRef.current = null;
      setRecording(false);
    }
  };

  return (
    <div data-testid="kids-app-shell" className="flex h-full w-full flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-900/70 bg-gradient-to-r from-indigo-950 via-slate-900 to-sky-950 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="text-lg">🧪</span>
          <span className="font-bold text-sm text-sky-300 tracking-wide">STEM Motion Lab</span>
          <span className="rounded-full bg-indigo-900/80 border border-indigo-500/50 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">Kids Mode</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button data-testid="kids-pack-manager-btn" onClick={() => setShowPackMgr(true)} className="rounded-full border border-sky-400/70 bg-sky-950/70 px-3 py-1 font-semibold text-sky-200 hover:bg-sky-900">📦 More Packs</button>
          <button data-testid="kids-wire-btn" onClick={() => { if (!st.wireComposerMode) st.setWireRouteKind("wire"); st.setWireComposerMode(!st.wireComposerMode); }} className={`rounded-full px-3 py-1 font-semibold border ${st.wireComposerMode ? "bg-emerald-600 border-emerald-300 text-white" : "bg-slate-800 border-slate-700 text-slate-200"}`}>
            🔌 {st.wireComposerMode ? "Connect ON" : "Connect Parts"}
          </button>
          {st.wireComposerMode && (
            <select value={st.wireRouteKind} onChange={(e) => st.setWireRouteKind(e.target.value as RouteKind)} className="rounded-full border border-emerald-400 bg-slate-900 px-2.5 py-1 text-[11px] text-emerald-200">
              <option value="wire">⚡ Electric Wire</option>
              <option value="water_channel">💧 Water Channel</option>
              <option value="pipe">🔧 Pipe</option>
            </select>
          )}
          <button onClick={() => st.updateCutaway({ enabled: !scene?.cutaway.enabled })} className={`rounded-full px-3 py-1 font-semibold border ${scene?.cutaway.enabled ? "bg-cyan-600 border-cyan-300 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>
            ✂️ {scene?.cutaway.enabled ? "Slice ON" : "Slice Open"}
          </button>
          <button onClick={() => st.setExplodeOverride((st.explodeOverride ?? 0) > 0.1 ? 0 : 0.75)} className={`rounded-full px-3 py-1 font-semibold border ${(st.explodeOverride ?? 0) > 0.1 ? "bg-amber-600 border-amber-300 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>
            💥 {(st.explodeOverride ?? 0) > 0.1 ? "Layers Lifted" : "Lift Layers"}
          </button>
          {scene && cardExporter && (
            <button data-testid="kids-science-poster-btn" onClick={() => { const art = cardExporter.exportScene(scene, frame); triggerDownload(new Blob([art.content], { type: art.mimeType }), art.filename); }} className="rounded-full border border-sky-400 bg-sky-700 px-3 py-1 font-semibold text-white">
              📄 Science Poster
            </button>
          )}
          <button onClick={() => void toggleRecord()} className={`rounded-full px-3 py-1 font-semibold border ${recording ? "bg-red-600 border-red-300 text-white animate-pulse" : "bg-emerald-700 border-emerald-400 text-white"}`}>
            {recording ? "⏹ Stop Video" : "🎥 Record Video"}
          </button>
          <button data-testid="switch-to-studio-btn" onClick={() => st.setActiveShell("studio")} className="rounded-full border border-slate-600 bg-slate-800 px-3 py-1 text-[11px] text-slate-200 hover:border-sky-400">
            🛠 Pro Studio
          </button>
        </div>
      </header>
      <AutosaveBanner shell="kids" />
      <PackManagerModal open={showPackMgr} onClose={() => setShowPackMgr(false)} audience="kids" onSelectPreset={(pid) => loadProject(pid)} />

      <div className="flex min-h-0 flex-1">
        <aside className="w-64 border-r border-slate-800 bg-slate-900/95 p-3 flex flex-col gap-3 overflow-y-auto">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Choose a Science Lab ({kidsPresets.length})</div>
          <div className="space-y-1.5">
            {kidsPresets.map((p) => (
              <button key={p.id} data-testid={`kids-proj-${p.id}`} onClick={() => loadProject(p.id)} className={`w-full rounded-lg border p-2 text-left transition ${activeProj === p.id ? "border-sky-400 bg-sky-950/60" : "border-slate-800 bg-slate-950/60 hover:border-slate-600"}`}>
                <div className="flex items-center gap-2">
                  <span className="text-base">{p.icon ?? "🔬"}</span>
                  <div>
                    <div className="font-semibold text-xs text-slate-100">{p.label}</div>
                    {p.subtitle && <div className="text-[10px] text-slate-400">{p.subtitle}</div>}
                  </div>
                </div>
              </button>
            ))}
          </div>
          {kidsLazyPacks.length > 0 && (
            <div className="border-t border-slate-800 pt-2 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Bonus Science Kits</div>
              {kidsLazyPacks.map((lp) => (
                <button key={lp.id} data-testid={`kids-load-pack-${lp.id}`} onClick={() => void ensureDomainPackLoaded(lp.id).then((loaded) => { const first = loaded?.presets?.find((x) => x.audiences.includes("kids")); if (first) loadProject(first.id); })} className="w-full rounded-lg border border-emerald-600/60 bg-emerald-950/50 p-2 text-left text-xs font-semibold text-emerald-200 hover:bg-emerald-900/50">
                  + {lp.icon ?? "📦"} Load {lp.label}
                </button>
              ))}
            </div>
          )}
          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">Spawn STEM Blocks ({kidsBlocks.length})</span>
              <button onClick={() => setShowBuilder(!showBuilder)} className="text-[10px] text-sky-300 underline">{showBuilder ? "Hide Rules" : "When→Then"}</button>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {kidsBlocks.slice(0, 8).map((m) => (
                <button key={m.macro_id} data-testid={`spawn-block-${m.macro_id}`} onClick={() => st.spawnPackBlockToAssembly(m.macro_id)} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-left text-[10.5px] hover:border-emerald-400 hover:bg-slate-900">
                  <div className="min-w-0 pr-1">
                    <div className="font-semibold text-slate-100 truncate">{m.title}</div>
                    <div className="text-[9px] text-slate-400 font-mono">{Object.keys(m.sockets).length} snap socket(s)</div>
                  </div>
                  <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[9.5px] font-bold text-white">+ Add</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <main ref={viewportRef} className="relative min-w-0 flex-1 overflow-hidden">
          <SceneCanvas slabRef={rt.slabRef} nodeSlabRef={rt.nodeSlabRef} nodeSlotIdsRef={rt.nodeSlotIdsRef} frameRef={rt.frameRef} cameraPoseRef={rt.cameraPoseRef} allowGizmos={false} />
          <OverlaySvg />
          <TelemetryPopover onSetParamOverride={rt.setParamOverride} />
          {scene && (
            <div className="pointer-events-none absolute left-3 top-3 max-w-md rounded-xl border border-sky-700/60 bg-slate-900/85 px-3 py-2 text-xs shadow-lg">
              <div className="font-bold text-sky-300">{scene.title}</div>
              {scene.description && <div className="text-[11px] text-slate-300 mt-0.5">{scene.description}</div>}
            </div>
          )}
          {st.wireStatusMsg && (
            <div data-testid="kids-wire-status" className="pointer-events-none absolute left-3 bottom-3 rounded-xl border border-emerald-400/70 bg-emerald-950/90 px-3 py-1.5 text-xs font-semibold text-emerald-200 shadow-lg">
              🔌 {st.wireStatusMsg}
            </div>
          )}
        </main>

        <aside className="w-76 border-l border-slate-800 bg-slate-900/95 p-3 flex flex-col gap-3 overflow-y-auto">
          {scene && (
            <>
              <SimMonitorPanel scene={scene} frame={frame} onApplyScenario={rt.applyScenario} onResetOverrides={rt.reset} compact />
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Experiment Controls</div>
                {scene.params.filter((p) => p.control !== "readonly").map((p) => {
                  const val = params[p.id] ?? p.value;
                  return (
                    <div key={p.id} className="space-y-1">
                      <div className="flex justify-between text-xs"><span className="font-medium text-slate-200">{p.label}</span><span className="font-mono text-sky-300">{val.toFixed(1)} {p.unit}</span></div>
                      <input type="range" min={p.min} max={p.max} step={p.step ?? (p.max - p.min) / 50} value={val} onChange={(e) => rt.setParamOverride(p.id, parseFloat(e.target.value))} className="w-full h-2 accent-sky-400 cursor-pointer" />
                    </div>
                  );
                })}
              </div>
              {showBuilder && <WhenThenRuleBuilder scene={scene} />}
            </>
          )}
        </aside>
      </div>

      <footer className="flex items-center gap-3 border-t border-slate-800 bg-slate-900 px-4 py-2 text-xs">
        <button onClick={() => st.setPlaying(!st.playing)} className="rounded-full bg-sky-600 px-4 py-1 font-bold text-white hover:bg-sky-500">{st.playing ? "⏸ Pause" : "▶ Play"}</button>
        <button onClick={() => rt.reset()} className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1">↺ Reset</button>
        <button onClick={() => st.setSpeed(st.speed === 1 ? 0.35 : 1)} className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1">{st.speed < 1 ? "🐢 Slow-Mo ON" : "⚡ Normal Speed"}</button>
        <input type="range" min={0} max={scene?.solver.duration_s ?? 10} step={0.05} value={frame?.sim_time_s ?? 0} onChange={(e) => rt.seek(parseFloat(e.target.value))} className="flex-1 accent-sky-400" />
        <span className="font-mono text-slate-300">{(frame?.sim_time_s ?? 0).toFixed(1)}s</span>
      </footer>
    </div>
  );
}
