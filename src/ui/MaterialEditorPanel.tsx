import { useState } from "react";
import type { MaterialSpec } from "../contracts/ir";
import { useStudioStore } from "../state/store";
const PRESETS: { label: string; spec: Partial<MaterialSpec> }[] = [{ label: "Steel", spec: { preset: "steel", color: "#94a3b8", metalness: 0.72, roughness: 0.3, opacity: 1 } }, { label: "Glass", spec: { preset: "glass", color: "#38bdf8", metalness: 0.1, roughness: 0.12, opacity: 0.42 } }, { label: "Flow Pipe", spec: { preset: "steel", color: "#1e3a5f", metalness: 0.45, roughness: 0.3, opacity: 0.94, flow_stripe: true, flow_speed: 1.5, flow_color: "#38bdf8" } }, { label: "Fluid Wave", spec: { preset: "fluid", color: "#0ea5e9", metalness: 0.08, roughness: 0.18, opacity: 0.8, wave_amp: 0.05, wave_speed: 1.2 } }];
export function MaterialEditorPanel() {
  const st = useStudioStore(), [err, setErr] = useState(""); if (!st.scene) return null;
  const sel = st.scene.materials.find((m) => m.id === st.selectedMaterialId) ?? st.scene.materials[0] ?? null;
  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1">{PRESETS.map((p) => <button key={p.label} onClick={() => { setErr(""); st.addMaterial(p.spec); }} className="rounded border border-slate-700 bg-slate-800 py-1 text-[10px]">+ {p.label}</button>)}</div>
      <div className="max-h-36 space-y-1 overflow-y-auto">{st.scene.materials.map((m) => <button key={m.id} onClick={() => st.setSelectedMaterialId(m.id)} className={`flex w-full justify-between rounded px-2 py-1 ${sel?.id === m.id ? "bg-sky-900/60 border border-sky-500/70" : "bg-slate-800/50"}`}><span className="font-mono text-[10px] truncate">{m.id}</span><span className="text-[9.5px] text-slate-400">{m.preset}</span></button>)}</div>
      {err && <div className="rounded bg-amber-950/50 p-1.5 text-[10px] text-amber-200">{err}</div>}
      {sel && <div className="space-y-2 rounded border border-sky-800/70 bg-slate-950/70 p-2"><div className="flex justify-between"><span className="font-mono text-sky-300">{sel.id}</span><button onClick={() => { const r = st.deleteMaterial(sel.id); setErr(r.ok ? "" : (r.reason ?? "")); }} className="rounded bg-red-950 px-2 py-0.5 text-[10px] text-red-300">Del</button></div><div className="flex justify-between"><span>Color</span><input type="color" value={sel.color} onChange={(e) => st.updateMaterial(sel.id, { color: e.target.value })} /></div><input type="range" min={0.05} max={1} step={0.02} value={sel.opacity} onChange={(e) => st.updateMaterial(sel.id, { opacity: parseFloat(e.target.value) })} className="w-full accent-sky-400" /><label className="flex justify-between"><span>Flow-Stripe</span><input type="checkbox" checked={Boolean(sel.flow_stripe)} onChange={(e) => st.updateMaterial(sel.id, { flow_stripe: e.target.checked, flow_speed: sel.flow_speed ?? 1.4, flow_color: sel.flow_color ?? "#38bdf8" })} /></label></div>}
    </div>
  );
}
