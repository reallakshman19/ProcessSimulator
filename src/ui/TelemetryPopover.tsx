import { metadataRegistry } from "../import/metadataRegistry";
import { useStudioStore } from "../state/store";

export function TelemetryPopover({ onSetParamOverride }: { onSetParamOverride: (id: string, v: number) => void }) {
  const { scene, frame, inspectedNodeId, setInspectedNodeId } = useStudioStore();
  if (!scene || !inspectedNodeId) return null;
  const node = scene.nodes.find((n) => n.id === inspectedNodeId);
  if (!node) return null;

  const b = node.bindings;
  const compId = b?.compartment_id;
  const linkId = b?.link_id;
  const comp = compId ? scene.sim_network?.compartments.find((c) => c.id === compId) : undefined;
  const link = linkId ? scene.sim_network?.links.find((l) => l.id === linkId) : undefined;
  const engMeta = metadataRegistry.get(node.id);
  const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));

  const relatedParamIds = new Set<string>();
  for (const pid of [b?.field_param, b?.fill_param, b?.flow_param, b?.spin_param, b?.rotate_param, b?.translate_param, b?.emissive_param, comp?.level_param, comp?.potential_param, link?.opening_param, link?.boost_param, link?.flow_param]) {
    if (pid) relatedParamIds.add(pid);
  }
  if (comp?.scalar_params) for (const pid of Object.values(comp.scalar_params)) relatedParamIds.add(pid);
  for (const r of scene.rules) {
    if (r.kind === "pid" && ((r.input_param && relatedParamIds.has(r.input_param)) || relatedParamIds.has(r.output_param))) {
      if (r.setpoint_param) relatedParamIds.add(r.setpoint_param);
      relatedParamIds.add(r.output_param);
    }
  }

  const relatedParams = scene.params.filter((p) => relatedParamIds.has(p.id));
  const compLevel = compId ? frame?.network_levels?.[compId] : undefined;
  const compPot = compId ? frame?.network_potentials?.[compId] : undefined;
  const linkFlow = linkId ? frame?.network_flows?.[linkId] : undefined;

  return (
    <div data-testid="telemetry-popover" className="absolute right-3 top-3 z-20 w-76 rounded-xl border border-sky-500/60 bg-slate-900/95 p-3 text-xs text-slate-100 shadow-2xl backdrop-blur">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Live 3D Telemetry &amp; Provenance</div>
          <div className="font-semibold text-slate-100">{node.name}</div>
          <div className="font-mono text-[10px] text-slate-400">{node.kind}{comp ? ` • ${comp.id}` : ""}{link ? ` • ${link.id}` : ""}</div>
        </div>
        <button data-testid="close-telemetry-btn" onClick={() => setInspectedNodeId(null)} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 hover:text-white">✕</button>
      </div>

      <div className="mt-2.5 space-y-2 max-h-96 overflow-y-auto pr-0.5">
        {engMeta && (
          <div data-testid="telemetry-ceg-meta" className="rounded-lg border border-amber-700/50 bg-amber-950/20 p-2 text-[10px] space-y-1">
            <div className="font-bold uppercase text-amber-300">Engineering Catalogue Sidecar</div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-slate-200">
              {engMeta.pipelineRef && <div>Line: <span className="text-sky-300">{engMeta.pipelineRef}</span></div>}
              {engMeta.pipingClass && <div>Class: <span className="text-amber-200">{engMeta.pipingClass}</span></div>}
              {engMeta.material && <div>Mat: {engMeta.material}</div>}
              {engMeta.schedule && <div>Sch: {engMeta.schedule}</div>}
              {engMeta.odMm !== undefined && <div>OD: {engMeta.odMm} mm</div>}
              {engMeta.wallThicknessMm !== undefined && <div>Wall: {engMeta.wallThicknessMm} mm</div>}
              {engMeta.dryMassKg !== undefined && <div>Mass: {engMeta.dryMassKg} kg</div>}
              {engMeta.temperatureC !== undefined && <div>T1: {engMeta.temperatureC} °C</div>}
              {engMeta.pressureKPa !== undefined && <div>P1: {engMeta.pressureKPa} kPa</div>}
              {engMeta.insulationThicknessMm !== undefined && <div>Insul: {engMeta.insulationThicknessMm} mm</div>}
            </div>
            {engMeta.catalogueRecordId && <div className="font-mono text-[9.5px] text-emerald-300 truncate">Cat: {engMeta.catalogueRecordId}</div>}
            {engMeta.supportRestraints && <div className="font-mono text-[9.5px] text-cyan-300">Restraints: {engMeta.supportRestraints.join(" + ")}</div>}
            {engMeta.diagnostics && engMeta.diagnostics.length > 0 && (
              <div className="text-[9.5px] text-amber-300">⚠ {engMeta.diagnostics[0].code}</div>
            )}
          </div>
        )}

        {comp && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1">
            <div className="flex justify-between text-[10.5px]"><span className="text-slate-400">Compartment</span><span className="font-semibold text-cyan-300">{comp.label ?? comp.id}</span></div>
            {compLevel !== undefined && (
              <div className="space-y-0.5">
                <div className="flex justify-between font-mono text-[10px]"><span>Inventory / Level</span><span className="text-emerald-300">{Math.round(compLevel * 100)}%</span></div>
                <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden"><div className="h-full bg-cyan-400" style={{ width: `${Math.min(100, Math.max(0, compLevel * 100))}%` }} /></div>
              </div>
            )}
            {compPot !== undefined && <div className="flex justify-between font-mono text-[10px]"><span className="text-slate-400">Potential / Head</span><span className="text-amber-300">{compPot.toFixed(2)}</span></div>}
          </div>
        )}

        {link && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1">
            <div className="flex justify-between text-[10.5px]"><span className="text-slate-400">{link.kind === "heat_transfer" ? "Thermal HX Link" : "Flow Link"}</span><span className="font-semibold text-emerald-300">{link.label ?? link.id}</span></div>
            {linkFlow !== undefined && (
              <div className="flex justify-between font-mono text-[10.5px]">
                <span>{link.kind === "heat_transfer" ? "Heat Duty Q" : "Live Flow"}</span>
                <span className={linkFlow >= 0 ? "text-emerald-300" : "text-amber-300"}>{linkFlow >= 0 ? "→ " : "← "}{Math.abs(linkFlow).toFixed(2)}</span>
              </div>
            )}
          </div>
        )}

        {relatedParams.length > 0 && (
          <div className="space-y-1.5">
            {relatedParams.map((p) => {
              const val = params[p.id] ?? p.value;
              if (p.control === "readonly") {
                return <div key={p.id} className="flex justify-between rounded bg-slate-950/70 px-2 py-1 font-mono text-[10.5px]"><span className="text-slate-400">{p.label}</span><span className="text-emerald-300">{val.toFixed(2)} {p.unit}</span></div>;
              }
              return (
                <div key={p.id} className="rounded bg-slate-950/70 px-2 py-1.5">
                  <div className="flex justify-between text-[10.5px]"><span>{p.label}</span><span className="font-mono text-sky-300">{val.toFixed(2)} {p.unit}</span></div>
                  <input type="range" min={p.min} max={p.max} step={p.step ?? (p.max - p.min) / 50} value={val} onChange={(e) => onSetParamOverride(p.id, parseFloat(e.target.value))} className="w-full accent-sky-400" />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
