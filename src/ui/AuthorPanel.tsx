import { useMemo, useState } from "react";
import { CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type AnnotationSpec, type KinematicJointSpec, type NodeKind, type NodeSpec, type RevealAxis, type Vec3 } from "../contracts/ir";
import { getAllPackGeomMacros, getAllPackSimMacros, listRouteStrategies, type MacroAssemblyV1, type RouteKind } from "../macros";
import { computePipeTotalLength, extractPipeSplineConfig, type PipeCornerMode } from "../render/splineBuilder";
import { useStudioStore } from "../state/store";

const NODE_KINDS: NodeKind[] = ["revolve_profile", "extrude_profile", "tube", "group", "capsule", "cylinder", "box", "plate", "torus", "coil", "mesh_grid", "fluid_volume"];
function Vec3Editor({ label, value, onChange }: { label: string; value: Vec3; onChange: (v: Vec3) => void }) {
  return <div><div className="mb-0.5 text-[10px] uppercase text-slate-400">{label}</div><div className="grid grid-cols-3 gap-1">{(["X", "Y", "Z"] as const).map((ax, i) => <input key={ax} type="number" step={0.1} value={value[i]} onChange={(e) => { const n: Vec3 = [...value], p = parseFloat(e.target.value); if (Number.isFinite(p)) { n[i] = p; onChange(n); } }} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10.5px]" />)}</div></div>;
}
function flattenHierarchy(nodes: NodeSpec[]): { node: NodeSpec; depth: number }[] {
  const byP = new Map<string | null, NodeSpec[]>(), valid = new Set(nodes.map((n) => n.id));
  for (const n of nodes) { const pid = n.parent_id && valid.has(n.parent_id) ? n.parent_id : null; const a = byP.get(pid) ?? []; a.push(n); byP.set(pid, a); }
  const out: { node: NodeSpec; depth: number }[] = []; const walk = (pid: string | null, d: number) => { if (d > 12) return; for (const n of byP.get(pid) ?? []) { out.push({ node: n, depth: d }); walk(n.id, d + 1); } };
  walk(null, 0); return out;
}

export function AuthorPanel() {
  const st = useStudioStore(), { scene, frame, resolvedSockets, selectedSocketFqn, setSelectedSocketFqn, showSocketGizmos, setShowSocketGizmos, addSocketRouteToAssembly, userMacroLibrary } = st;
  const [newKind, setNewKind] = useState<NodeKind>("box"), [newAnnKind, setNewAnnKind] = useState<AnnotationSpec["kind"]>("label"), [routeFrom, setRouteFrom] = useState(""), [routeTo, setRouteTo] = useState(""), [routeKind, setRouteKind] = useState<RouteKind>("pipe"), [newJointKind, setNewJointKind] = useState<KinematicJointSpec["kind"]>("revolute"), [macroErr, setMacroErr] = useState("");
  const treeRows = useMemo(() => (scene ? flattenHierarchy(scene.nodes) : []), [scene]);
  if (!scene) return null;
  const selNode = scene.nodes.find((n) => n.id === st.selectedNodeId) ?? null, curTime = frame?.sim_time_s ?? 0, pipeCfg = selNode?.kind === "tube" ? extractPipeSplineConfig(selNode.geom) : null, pipeLen = pipeCfg ? computePipeTotalLength(pipeCfg) : 0;
  const macroAsm = scene.macro_assembly as MacroAssemblyV1 | undefined, socketList = Object.values(resolvedSockets);
  const geomMacroMap = useMemo(() => { const m = new Map(getAllPackGeomMacros().map((d) => [d.macro_id, d])); for (const d of userMacroLibrary.geom_macros) m.set(d.macro_id, d); for (const d of macroAsm?.geom_macros ?? []) m.set(d.macro_id, d); return m; }, [macroAsm, userMacroLibrary]);
  const simMacroMap = useMemo(() => { const m = new Map(getAllPackSimMacros().map((d) => [d.macro_id, d])); for (const d of userMacroLibrary.sim_macros) m.set(d.macro_id, d); for (const d of macroAsm?.sim_macros ?? []) m.set(d.macro_id, d); return m; }, [macroAsm, userMacroLibrary]);

  return (
    <div className="space-y-3 text-xs">
      {macroAsm && macroAsm.schema_version === "macro-assembly-v1" && (
        <details data-testid="live-macro-inspector" className="rounded border border-emerald-700/70 bg-emerald-950/20 p-2 space-y-2" open>
          <summary className="cursor-pointer font-semibold text-[10px] uppercase text-emerald-300">Live Parametric Macros ({macroAsm.instances.length} Geom • {macroAsm.socket_routes?.length ?? 0} Routes • {macroAsm.sim_instances?.length ?? 0} Sim)</summary>
          {macroErr && <div className="rounded bg-red-950/70 px-2 py-1 text-[10px] text-red-200">{macroErr}</div>}
          <div className="rounded border border-slate-800 bg-slate-950/80 p-2 space-y-1.5">
            <label className="flex items-center justify-between text-[10px] text-cyan-300 font-semibold"><span>3D Socket Gizmos ({socketList.length})</span><input data-testid="toggle-socket-gizmos" type="checkbox" checked={showSocketGizmos} onChange={(e) => setShowSocketGizmos(e.target.checked)} /></label>
            {selectedSocketFqn && <div data-testid="selected-socket-pill" className="rounded bg-cyan-950/60 border border-cyan-700 px-1.5 py-1 font-mono text-[9.5px] text-cyan-200 flex justify-between items-center"><span className="truncate">{selectedSocketFqn}</span><div className="flex gap-1"><button onClick={() => setRouteFrom(selectedSocketFqn)} className="rounded bg-slate-800 px-1 text-[9px]">From</button><button onClick={() => setRouteTo(selectedSocketFqn)} className="rounded bg-slate-800 px-1 text-[9px]">To</button></div></div>}
            {socketList.length >= 2 && (
              <div className="space-y-1 pt-1 border-t border-slate-800">
                <div className="grid grid-cols-2 gap-1 text-[9.5px]">
                  <select data-testid="route-from-select" value={routeFrom} onChange={(e) => { setRouteFrom(e.target.value); setSelectedSocketFqn(e.target.value || null); }} className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"><option value="">From socket...</option>{socketList.map((s) => <option key={s.fqn} value={s.fqn}>{s.fqn}</option>)}</select>
                  <select data-testid="route-to-select" value={routeTo} onChange={(e) => setRouteTo(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"><option value="">To socket...</option>{socketList.map((s) => <option key={s.fqn} value={s.fqn}>{s.fqn}</option>)}</select>
                </div>
                <div className="flex gap-1 text-[9.5px]"><select data-testid="route-kind-select" value={routeKind} onChange={(e) => setRouteKind(e.target.value as RouteKind)} className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono">{listRouteStrategies().map((rk) => <option key={rk} value={rk}>{rk}</option>)}</select><button data-testid="auto-route-sockets-btn" disabled={!routeFrom || !routeTo || routeFrom === routeTo} onClick={() => { const r = addSocketRouteToAssembly(routeFrom, routeTo, 219.1, routeKind); setMacroErr(r.ok ? "" : (r.error ?? "")); }} className="flex-1 rounded bg-cyan-700 py-1 text-[10px] font-semibold text-white disabled:opacity-40">+ Auto-Route ({routeKind})</button></div>
              </div>
            )}
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
            {macroAsm.instances.map((inst) => {
              const def = geomMacroMap.get(inst.macro_id); if (!def) return null;
              return <div key={inst.id} className="rounded border border-slate-800 bg-slate-950/70 p-2 space-y-1"><div className="font-mono text-[10px] text-sky-300">{inst.id} <span className="text-slate-400">({inst.macro_id})</span></div>{Object.entries(def.inputs_schema).map(([k, spec]) => { const cv = inst.inputs?.[k] ?? spec.default; if (spec.type === "boolean") return <label key={k} className="flex justify-between text-[10px]"><span>{spec.label || k}</span><input type="checkbox" checked={Boolean(cv)} onChange={(e) => { const r = st.updateMacroInstanceInput("geom", inst.id, k, e.target.checked); setMacroErr(r.ok ? "" : (r.error ?? "")); }} /></label>; if (spec.type === "number" || spec.type === "integer") return <div key={k} className="text-[10px]"><div className="flex justify-between"><span>{spec.label || k}</span><span className="font-mono text-emerald-300">{Number(cv)} {spec.unit}</span></div><input data-testid={`macro-input-${inst.id}-${k}`} type="range" min={spec.min ?? 0} max={spec.max ?? 5000} step={spec.step ?? (spec.type === "integer" ? 1 : 25)} value={Number(cv)} onChange={(e) => { const r = st.updateMacroInstanceInput("geom", inst.id, k, parseFloat(e.target.value)); setMacroErr(r.ok ? "" : (r.error ?? "")); }} className="w-full accent-emerald-400" /></div>; return null; })}</div>;
            })}
            {(macroAsm.sim_instances ?? []).map((sim) => {
              const def = simMacroMap.get(sim.macro_id); if (!def?.inputs_schema) return null;
              return <div key={sim.id} className="rounded border border-slate-800 bg-slate-950/70 p-2 space-y-1"><div className="font-mono text-[10px] text-amber-300">{sim.id} <span className="text-slate-400">({sim.macro_id})</span></div>{Object.entries(def.inputs_schema).map(([k, spec]) => { const cv = sim.inputs?.[k] ?? spec.default; return <div key={k} className="text-[10px]"><div className="flex justify-between"><span>{spec.label || k}</span><span className="font-mono text-amber-300">{Number(cv)} {spec.unit}</span></div><input data-testid={`macro-sim-input-${sim.id}-${k}`} type="range" min={spec.min ?? 0} max={spec.max ?? 20} step={0.1} value={Number(cv)} onChange={(e) => { const r = st.updateMacroInstanceInput("sim", sim.id, k, parseFloat(e.target.value)); setMacroErr(r.ok ? "" : (r.error ?? "")); }} className="w-full accent-amber-400" /></div>; })}</div>;
            })}
          </div>
        </details>
      )}
      <div className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-2">
        <div className="text-[10px] font-semibold uppercase text-slate-400">Add Primitive</div>
        <div className="flex gap-1.5"><select value={newKind} onChange={(e) => setNewKind(e.target.value as NodeKind)} className="flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1">{NODE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select><button onClick={() => st.addNode(newKind)} className="rounded bg-sky-600 px-2.5 py-1 font-semibold text-white">+ Add</button></div>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase text-slate-400">Scene Nodes ({scene.nodes.length})</span><button onClick={() => st.openDynamicTable("nodes")} className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] text-sky-300 hover:bg-slate-700">📊 Table</button></div>
        <div data-testid="hierarchy-tree" className="max-h-36 space-y-1 overflow-y-auto pr-0.5">{treeRows.map(({ node: n, depth }) => <button key={n.id} onClick={() => st.setSelectedNodeId(n.id)} style={{ paddingLeft: `${8 + depth * 14}px` }} className={`flex w-full items-center justify-between rounded pr-2 py-1.5 text-left ${st.selectedNodeId === n.id ? "bg-sky-900/60 border border-sky-500/70 text-sky-100" : "bg-slate-800/50 border border-transparent hover:bg-slate-800"}`}><span className="truncate">{depth > 0 && <span className="text-slate-500 mr-1">└</span>}{n.name}</span><span className="font-mono text-[10px] text-slate-400 ml-2">{n.kind}</span></button>)}</div>
      </div>
      {selNode && (
        <div className="space-y-2 rounded border border-sky-800/70 bg-slate-950/70 p-2.5">
          <div className="flex items-center justify-between"><span className="font-mono text-[10.5px] text-sky-300">{selNode.id}</span><div className="flex gap-1"><button onClick={() => st.duplicateNode(selNode.id)} className="rounded bg-slate-800 px-2 py-0.5 text-[10px]">Dup</button><button onClick={() => st.deleteNode(selNode.id)} className="rounded bg-red-950 px-2 py-0.5 text-[10px] text-red-300">Del</button></div></div>
          <input type="text" value={selNode.name} onChange={(e) => st.updateNode(selNode.id, { name: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1" />
          {pipeCfg && <div data-testid="spline-editor" className="rounded border border-amber-700/70 bg-slate-900/80 p-2 space-y-1.5"><div className="flex justify-between"><span className="text-[10px] font-semibold uppercase text-amber-300">Spline ({pipeCfg.points.length} pts • L={pipeLen.toFixed(2)})</span><button data-testid="append-waypoint-btn" onClick={() => st.appendTubeWaypoint(selNode.id)} className="rounded bg-amber-700 px-1.5 py-0.5 text-[10px] text-white">+ Pt</button></div><div className="grid grid-cols-2 gap-1 text-[10px]"><select value={pipeCfg.cornerMode} onChange={(e) => st.updateNodeGeom(selNode.id, { corner_mode: e.target.value as PipeCornerMode })} className="rounded border border-slate-700 bg-slate-950 px-1"><option value="fillet_elbow">fillet_elbow</option><option value="catmull_rom">catmull_rom</option></select><input type="number" step={0.02} min={0.02} value={pipeCfg.radius} onChange={(e) => { const r = parseFloat(e.target.value); if (r > 0) st.updateNodeGeom(selNode.id, { radius: r }); }} className="rounded border border-slate-700 bg-slate-950 px-1 font-mono" /></div></div>}
          <Vec3Editor label="Local Position" value={selNode.position} onChange={(v) => st.updateNode(selNode.id, { position: v })} />
          <Vec3Editor label="Rotation (deg)" value={selNode.rotation_deg} onChange={(v) => st.updateNode(selNode.id, { rotation_deg: v })} />
          <Vec3Editor label="Scale" value={selNode.scale} onChange={(v) => st.updateNode(selNode.id, { scale: v })} />
          <Vec3Editor label="Local Pivot" value={selNode.pivot ?? [0, 0, 0]} onChange={(v) => st.updateNode(selNode.id, { pivot: v })} />
          <div className="rounded border border-slate-800 bg-slate-900/70 p-1.5 space-y-1.5 text-[10px]"><div className="flex items-center justify-between gap-1"><span className="text-slate-400">Clip Layer</span><select value={selNode.clip_mask ?? CLIP_MASK_ALL} onChange={(e) => st.updateNode(selNode.id, { clip_mask: Number(e.target.value), clippable: true })} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono"><option value={CLIP_MASK_ALL}>All Layers</option><option value={CLIP_MASK_SHELL_WALLS}>Shell / Walls (0x1)</option><option value={CLIP_MASK_STRUCTURE}>Structure (0x2)</option><option value={CLIP_MASK_MEP}>MEP / Piping (0x4)</option></select></div><div className="flex items-center justify-between gap-1"><span className="text-slate-400">Reveal Sweep</span><select value={selNode.reveal?.axis ?? "y"} onChange={(e) => st.updateNode(selNode.id, { reveal: { axis: e.target.value as RevealAxis, progress: selNode.reveal?.progress ?? 1 } })} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono">{(["y", "-y", "x", "-x", "z", "-z"] as RevealAxis[]).map((ax) => <option key={ax} value={ax}>{ax}</option>)}</select><input type="range" min={0} max={1} step={0.02} value={selNode.reveal?.progress ?? 1} onChange={(e) => st.updateNode(selNode.id, { reveal: { axis: selNode.reveal?.axis ?? "y", progress: parseFloat(e.target.value) } })} className="w-24 accent-cyan-400" /></div></div>
          <div className="grid grid-cols-3 gap-1 pt-1"><button onClick={() => st.captureNodeKeyframe(selNode.id, "position", curTime)} className="rounded bg-indigo-900/70 py-1 text-[10px] text-indigo-200">+ Pos KF</button><button onClick={() => st.captureNodeKeyframe(selNode.id, "rotation_deg", curTime)} className="rounded bg-indigo-900/70 py-1 text-[10px] text-indigo-200">+ Rot KF</button><button onClick={() => st.captureNodeKeyframe(selNode.id, "scale", curTime)} className="rounded bg-indigo-900/70 py-1 text-[10px] text-indigo-200">+ Scl KF</button></div>
        </div>
      )}

      <details data-testid="kinematics-panel" className="rounded border border-purple-700/60 bg-purple-950/20 p-2 space-y-2">
        <summary className="cursor-pointer font-semibold text-[10px] uppercase text-purple-300">Kinematic Joints ({(scene.joints ?? []).length})</summary>
        <label className="flex items-center justify-between text-[10px] text-slate-300"><span>3D Pivot &amp; Joint Gizmos</span><input type="checkbox" checked={st.showJointGizmos} onChange={(e) => st.setShowJointGizmos(e.target.checked)} /></label>
        <div className="flex gap-1 text-[10px]">
          <select data-testid="new-joint-kind-select" value={newJointKind} onChange={(e) => setNewJointKind(e.target.value as KinematicJointSpec["kind"])} className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono">
            <option value="revolute">revolute</option><option value="prismatic">prismatic</option><option value="gear_couple">gear_couple</option><option value="crank_slider">crank_slider</option><option value="ik_2bone">ik_2bone</option><option value="explode_group">explode_group</option>
          </select>
          <button data-testid="add-joint-btn" onClick={() => {
            const id = `j_${Date.now().toString(36).slice(-4)}`, n0 = selNode?.id ?? scene.nodes[0]?.id ?? "", n1 = scene.nodes[1]?.id ?? n0, p0 = scene.params[0]?.id ?? "drive";
            if (!n0 && newJointKind !== "explode_group") return;
            if (newJointKind === "revolute") st.addJoint({ id, kind: "revolute", target_node_id: n0, axis: [0, 1, 0], angle_param: p0, multiplier: 1 });
            else if (newJointKind === "prismatic") st.addJoint({ id, kind: "prismatic", target_node_id: n0, axis: [1, 0, 0], travel_param: p0, multiplier: 1 });
            else if (newJointKind === "gear_couple") st.addJoint({ id, kind: "gear_couple", driver_node_id: n0, driven_node_id: n1, axis: [0, 0, 1], ratio: -0.5 });
            else if (newJointKind === "crank_slider") st.addJoint({ id, kind: "crank_slider", crank_node_id: n0, slider_node_id: n1, angle_param: p0, crank_radius: 0.6, rod_length: 1.8 });
            else if (newJointKind === "ik_2bone") st.addJoint({ id, kind: "ik_2bone", upper_node_id: n0, lower_node_id: n1, upper_length: 1.4, lower_length: 1.2, bend_direction: 1, plane: "xy" });
            else st.addJoint({ id, kind: "explode_group", target_tags: ["level:2"], mode: "vertical_floor_lift", step_spacing: 1.8 });
          }} className="rounded bg-purple-700 px-2 py-0.5 font-semibold text-white hover:bg-purple-600">+ Joint</button>
        </div>
        <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
          {(scene.joints ?? []).map((j) => (
            <div key={j.id} className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/80 px-1.5 py-1 text-[10px]">
              <span className="font-mono text-purple-300">{j.id} <span className="text-slate-400">({j.kind})</span></span>
              <button onClick={() => st.deleteJoint(j.id)} className="text-red-400 hover:text-red-300 px-1">✕</button>
            </div>
          ))}
        </div>
      </details>
      <div className="space-y-1 border-t border-slate-800 pt-2"><div className="flex justify-between"><span className="text-[10px] font-semibold uppercase text-slate-400">Tags ({scene.annotations.length})</span><div className="flex gap-1"><button onClick={() => st.openDynamicTable("annotations")} className="rounded bg-slate-800 px-1.5 text-[9.5px] text-sky-300 hover:bg-slate-700">Table</button><select value={newAnnKind} onChange={(e) => setNewAnnKind(e.target.value as AnnotationSpec["kind"])} className="rounded border border-slate-700 bg-slate-800 px-1 text-[10px]"><option value="label">label</option><option value="badge">badge</option><option value="pid_link">pid_link</option></select><button onClick={() => st.addAnnotation(newAnnKind)} className="rounded bg-slate-800 px-2 text-[10px]">+</button></div></div></div>
    </div>
  );
}
