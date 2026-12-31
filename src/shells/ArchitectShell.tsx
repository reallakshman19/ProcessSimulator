import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type LightingSpec } from "../contracts/ir";
import { triggerDownload } from "../export/canvasRecorder";
import { importCadOrMeshFile, synthesizeArchThermalZones } from "../import";
import {
  compileMacroAssembly, getAllPackGeomMacros, getPackPresetById, getPackRegistryVersion,
  hydrateInstalledUniversalPacks, listPackExporters, listPackPresets, subscribePackRegistry,
} from "../macros";
import { OverlaySvg } from "../overlay/OverlaySvg";
import { SceneCanvas } from "../render/SceneCanvas";
import { useSimulationRuntime } from "../runtime/useSimulationRuntime";
import { useStudioStore } from "../state/store";
import { AutosaveBanner } from "../ui/AutosaveBanner";
import { PackManagerModal } from "../ui/PackManagerModal";
import { SimMonitorPanel } from "../ui/SimMonitorPanel";
import { TelemetryPopover } from "../ui/TelemetryPopover";

export function ArchitectShell() {
  const st = useStudioStore();
  const { scene, frame } = st;
  const fileRef = useRef<HTMLInputElement>(null);
  const [activePreset, setActivePreset] = useState("arch_smart_tower");
  const [importMsg, setImportMsg] = useState("");
  const [autoZones, setAutoZones] = useState(true);
  const [showPackMgr, setShowPackMgr] = useState(false);

  useSyncExternalStore(subscribePackRegistry, getPackRegistryVersion, getPackRegistryVersion);
  useEffect(() => { void hydrateInstalledUniversalPacks(); }, []);

  const archPresets = listPackPresets("architect");
  const archBlocks = getAllPackGeomMacros("architect");
  const scheduleExporter = listPackExporters(["architecture"]).find((e) => e.id === "arch_zone_schedule_csv");

  const loadPreset = (id: string) => {
    const pr = getPackPresetById(id) ?? archPresets[0];
    if (!pr) return;
    setActivePreset(pr.id);
    if (pr.kind === "macro") {
      const lib = useStudioStore.getState().userMacroLibrary;
      const res = compileMacroAssembly(pr.data, "m", lib.geom_macros, lib.sim_macros);
      if (res.ok) st.applyCompiledMacroScene(res.scene, res.sockets);
    } else {
      st.loadSceneObject(pr.data);
    }
    st.setPlaying(true);
  };

  const rt = useSimulationRuntime(() => loadPreset("arch_smart_tower"));
  const params = frame?.params ?? (scene ? Object.fromEntries(scene.params.map((p) => [p.id, p.value])) : {});

  const handleBimFile = async (file: File) => {
    setImportMsg(`Importing ${file.name}…`);
    const res = await importCadOrMeshFile(file, {
      targetSceneUnit: scene?.units.length ?? "m",
      dxfMode: "floorplan_3d",
      dxfFloorplan: { wallHeight: 3.2, wallThickness: 0.22, slabThickness: 0.24 },
      ifcOptions: { autoFloorLiftJoint: true, autoInstanceColumns: true },
    });
    if (!res.ok || !res.subtree) {
      setImportMsg(res.diagnostics.map((d) => d.message).join("; "));
      return;
    }
    const sub = res.subtree;
    if (autoZones) {
      const synth = synthesizeArchThermalZones(sub);
      sub.materials = [...sub.materials, ...synth.materials];
      sub.nodes = [...sub.nodes, ...synth.nodes];
      sub.params = [...(sub.params ?? []), ...synth.params];
      sub.rules = [...(sub.rules ?? []), ...synth.rules];
      sub.sim_network = synth.sim_network;
      sub.scenarios = synth.scenarios;
      setImportMsg(`Imported ${file.name} + ${synth.zoneCount} auto thermal zone(s)!`);
    } else {
      setImportMsg(`Imported ${file.name} (${sub.nodes.length} elements).`);
    }
    st.registerImportedSubtree(res.asset, sub, true);
    if (sub.sim_network || sub.rules?.length || sub.scenarios?.length) {
      st.commitSceneMutation((d) => {
        if (sub.rules?.length) d.rules = [...sub.rules];
        if (sub.sim_network) d.sim_network = sub.sim_network;
        if (sub.scenarios?.length) d.scenarios = sub.scenarios;
        d.lighting = { preset: "daylight", sun_azimuth_deg: 45, sun_elevation_deg: 52, crease_edges: true, shadows: true };
      });
    }
  };

  return (
    <div data-testid="architect-app-shell" className="flex h-full w-full flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-900/60 bg-slate-900 px-4 py-2 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="text-base">🏛️</span>
          <span className="font-bold text-cyan-300 tracking-wide">CutawayMotion Architect</span>
          <span className="rounded bg-cyan-950 border border-cyan-700/60 px-2 py-0.5 font-mono text-[10px] text-cyan-200">BIM • Sun • Zones</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button data-testid="arch-pack-manager-btn" onClick={() => setShowPackMgr(true)} className="rounded border border-sky-500/60 bg-sky-950/70 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-900">📦 Packs</button>
          <input ref={fileRef} type="file" accept=".ifc,.dxf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleBimFile(f); }} />
          <button data-testid="arch-import-bim-btn" onClick={() => fileRef.current?.click()} className="rounded border border-cyan-500/60 bg-cyan-950/70 px-2.5 py-1 font-semibold text-cyan-200 hover:bg-cyan-900">📐 Import IFC / DXF</button>
          {scene && scheduleExporter && (
            <button onClick={() => { const art = scheduleExporter.exportScene(scene, frame); triggerDownload(new Blob([art.content], { type: art.mimeType }), art.filename); }} className="rounded border border-emerald-600/60 bg-emerald-950/60 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-900">⬇ Zone Schedule CSV</button>
          )}
          <button data-testid="arch-to-studio-btn" onClick={() => st.setActiveShell("studio")} className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:border-sky-400">🛠 Pro Studio</button>
          <button data-testid="arch-to-kids-btn" onClick={() => st.setActiveShell("kids")} className="rounded border border-indigo-700 bg-indigo-950/60 px-2.5 py-1 text-indigo-200 hover:border-indigo-400">🧪 Kids Lab</button>
        </div>
      </header>
      <AutosaveBanner shell="architect" />
      <PackManagerModal open={showPackMgr} onClose={() => setShowPackMgr(false)} audience="architect" onSelectPreset={(pid) => loadPreset(pid)} />

      <div className="flex min-h-0 flex-1">
        <aside className="w-64 border-r border-slate-800 bg-slate-900/95 p-3 flex flex-col gap-3 overflow-y-auto text-xs">
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">Architectural Studies ({archPresets.length})</div>
            {archPresets.map((pr) => (
              <button key={pr.id} data-testid={`arch-preset-${pr.id}`} onClick={() => loadPreset(pr.id)} className={`w-full rounded-lg border p-2 text-left transition ${activePreset === pr.id ? "border-cyan-400 bg-cyan-950/50" : "border-slate-800 bg-slate-950/60 hover:border-slate-600"}`}>
                <div className="font-semibold text-slate-100">{pr.icon ?? "🏛️"} {pr.label}</div>
                {pr.subtitle && <div className="text-[10px] text-slate-400 mt-0.5">{pr.subtitle}</div>}
              </button>
            ))}
          </div>
          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-300">
              <span>BIM Auto-Zone Sim</span>
              <input type="checkbox" checked={autoZones} onChange={(e) => setAutoZones(e.target.checked)} />
            </div>
            {importMsg && <div className="rounded border border-cyan-800 bg-cyan-950/40 p-1.5 text-[10px] text-cyan-200">{importMsg}</div>}
          </div>
          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Building Modules ({archBlocks.length})</div>
            <div className="space-y-1">
              {archBlocks.map((m) => (
                <button key={m.macro_id} onClick={() => st.spawnPackBlockToAssembly(m.macro_id)} className="flex w-full items-center justify-between rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5 text-left text-[10px] hover:border-cyan-400">
                  <span className="truncate pr-1 text-slate-200">{m.title}</span>
                  <span className="rounded bg-cyan-800 px-1.5 py-0.5 text-[9px] font-bold text-white">+ Add</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <main className="relative min-w-0 flex-1 overflow-hidden">
          <SceneCanvas slabRef={rt.slabRef} nodeSlabRef={rt.nodeSlabRef} nodeSlotIdsRef={rt.nodeSlotIdsRef} frameRef={rt.frameRef} cameraPoseRef={rt.cameraPoseRef} />
          <OverlaySvg />
          <TelemetryPopover onSetParamOverride={rt.setParamOverride} />
          {scene && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-800 bg-slate-900/85 px-3 py-1.5 text-[10.5px] text-slate-300">
              <div className="font-semibold text-cyan-300">{scene.title}</div>
              <div>Click any Thermal Zone, Door, or Duct to inspect live temperatures &amp; PID control.</div>
            </div>
          )}
        </main>

        <aside className="w-80 border-l border-slate-800 bg-slate-900/95 p-3 flex flex-col gap-3 overflow-y-auto text-xs">
          {scene && (
            <>
              <div className="rounded-lg border border-amber-700/50 bg-amber-950/15 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-amber-300">Sun Path &amp; Look-Dev</span>
                  <select value={scene.lighting?.preset ?? "daylight"} onChange={(e) => st.updateLighting({ preset: e.target.value as LightingSpec["preset"] })} className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px]">
                    <option value="daylight">Daylight Sun</option><option value="studio">Studio</option><option value="blueprint">Blueprint</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-1 text-[10px]">
                  <button onClick={() => st.updateLighting({ preset: "daylight", sun_azimuth_deg: 65, sun_elevation_deg: 24 })} className="rounded bg-slate-800 py-1 hover:bg-slate-700">🌅 Morning</button>
                  <button onClick={() => st.updateLighting({ preset: "daylight", sun_azimuth_deg: 155, sun_elevation_deg: 76 })} className="rounded bg-slate-800 py-1 hover:bg-slate-700">☀️ Noon</button>
                  <button onClick={() => st.updateLighting({ preset: "daylight", sun_azimuth_deg: 265, sun_elevation_deg: 16 })} className="rounded bg-slate-800 py-1 hover:bg-slate-700">🌇 Sunset</button>
                </div>
                <div><div className="flex justify-between text-[10px]"><span>Azimuth</span><span className="font-mono text-amber-300">{Math.round(frame?.sun_azimuth_deg ?? scene.lighting?.sun_azimuth_deg ?? 45)}°</span></div><input type="range" min={0} max={360} step={2} value={scene.lighting?.sun_azimuth_deg ?? 45} onChange={(e) => st.updateLighting({ preset: "daylight", sun_azimuth_deg: parseFloat(e.target.value) })} className="w-full accent-amber-400" /></div>
                <div><div className="flex justify-between text-[10px]"><span>Elevation</span><span className="font-mono text-amber-300">{Math.round(frame?.sun_elevation_deg ?? scene.lighting?.sun_elevation_deg ?? 52)}°</span></div><input type="range" min={2} max={89} step={1} value={scene.lighting?.sun_elevation_deg ?? 52} onChange={(e) => st.updateLighting({ preset: "daylight", sun_elevation_deg: parseFloat(e.target.value) })} className="w-full accent-amber-400" /></div>
                <div className="grid grid-cols-3 gap-1 text-[10px]">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(scene.lighting?.clay_mode)} onChange={(e) => st.updateLighting({ clay_mode: e.target.checked })} /> Clay</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(scene.lighting?.crease_edges)} onChange={(e) => st.updateLighting({ crease_edges: e.target.checked })} /> Edges</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={scene.lighting?.shadows !== false} onChange={(e) => st.updateLighting({ shadows: e.target.checked })} /> Shadows</label>
                </div>
              </div>

              <div className="rounded-lg border border-cyan-800/60 bg-slate-950/70 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-cyan-300">Section Box &amp; Floor-Lift</span>
                  <button onClick={() => st.updateCutaway({ enabled: !scene.cutaway.enabled, mode: "box", box_min: scene.cutaway.box_min ?? [-6, -1, -5], box_max: scene.cutaway.box_max ?? [6, 9, 2.5] })} className={`rounded px-2 py-0.5 text-[10px] font-semibold ${scene.cutaway.enabled ? "bg-cyan-600 text-white" : "bg-slate-800 text-slate-300"}`}>{scene.cutaway.enabled ? "Box ON" : "Box OFF"}</button>
                </div>
                {scene.cutaway.mode === "box" && scene.cutaway.box_max && (
                  <div><div className="flex justify-between text-[10px]"><span>Cut Depth (Z-Max)</span><span className="font-mono text-cyan-300">{scene.cutaway.box_max[2].toFixed(2)} m</span></div><input type="range" min={-4} max={8} step={0.1} value={scene.cutaway.box_max[2]} onChange={(e) => { const bm = scene.cutaway.box_max ?? [6, 9, 2.5]; st.updateCutaway({ box_max: [bm[0], bm[1], parseFloat(e.target.value)] }); }} className="w-full accent-cyan-400" /></div>
                )}
                <div><div className="flex justify-between text-[10px]"><span>Storey Floor-Lift Explode</span><span className="font-mono text-amber-300">{Math.round((st.explodeOverride ?? frame?.explode_factor ?? 0) * 100)}%</span></div><input type="range" min={0} max={1} step={0.02} value={st.explodeOverride ?? frame?.explode_factor ?? 0} onChange={(e) => st.setExplodeOverride(parseFloat(e.target.value))} className="w-full accent-amber-400" /></div>
                <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-800">
                  <span>Slice Layers</span>
                  <div className="flex gap-2">
                    {([[CLIP_MASK_SHELL_WALLS, "Walls"], [CLIP_MASK_STRUCTURE, "Struct"], [CLIP_MASK_MEP, "MEP"]] as const).map(([bit, lbl]) => {
                      const curMask = scene.cutaway.affect_mask ?? CLIP_MASK_ALL, on = (curMask & bit) !== 0;
                      return <label key={lbl} className="flex items-center gap-0.5"><input type="checkbox" checked={on} onChange={() => st.updateCutaway({ affect_mask: on ? (curMask & ~bit) : (curMask | bit) })} /><span>{lbl}</span></label>;
                    })}
                  </div>
                </div>
              </div>

              <SimMonitorPanel scene={scene} frame={frame} onApplyScenario={rt.applyScenario} onResetOverrides={rt.reset} />

              <div className="space-y-1.5 border-t border-slate-800 pt-2">
                <div className="text-[10px] font-bold uppercase text-slate-400">Building Controls</div>
                {scene.params.filter((p) => p.control !== "readonly").map((p) => {
                  const val = params[p.id] ?? p.value;
                  return (
                    <div key={p.id}>
                      <div className="flex justify-between text-[11px]"><span>{p.label}</span><span className="font-mono text-cyan-300">{val.toFixed(1)} {p.unit}</span></div>
                      <input type="range" min={p.min} max={p.max} step={p.step ?? (p.max - p.min) / 50} value={val} onChange={(e) => rt.setParamOverride(p.id, parseFloat(e.target.value))} className="w-full accent-cyan-400" />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="flex items-center gap-2 border-t border-slate-800 bg-slate-900 px-4 py-2 text-xs">
        <button onClick={() => st.setPlaying(!st.playing)} className="rounded bg-cyan-600 px-3 py-1 font-semibold text-white">{st.playing ? "Pause" : "Play"}</button>
        <button onClick={() => rt.reset()} className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1">Reset</button>
        <input type="range" min={0} max={scene?.solver.duration_s ?? 12} step={0.05} value={frame?.sim_time_s ?? 0} onChange={(e) => rt.seek(parseFloat(e.target.value))} className="flex-1 accent-cyan-400" />
        <span className="font-mono text-slate-300">{(frame?.sim_time_s ?? 0).toFixed(1)}s</span>
      </footer>
    </div>
  );
}
