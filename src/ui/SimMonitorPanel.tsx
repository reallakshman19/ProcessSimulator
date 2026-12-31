import { useEffect, useRef, useState } from "react";
import type { EngineFrame, SceneIr, SimScenarioSpec } from "../contracts/ir";

interface Props {
  scene: SceneIr;
  frame: EngineFrame | null;
  onApplyScenario: (sc: SimScenarioSpec) => void;
  onResetOverrides: () => void;
  compact?: boolean;
}

const PEN_COLORS = ["#38bdf8", "#f59e0b", "#10b981", "#f472b6"];
const MAX_SAMPLES = 90;

/**
 * Reusable Live Strip-Chart Trend Recorder + Scenario / "What If?" Trigger Bar.
 * Shared across Pro Studio (Process Upsets / HVAC Events) and Kids STEM Lab ("What If?" buttons).
 */
export function SimMonitorPanel({ scene, frame, onApplyScenario, onResetOverrides, compact = false }: Props) {
  const [samples, setSamples] = useState<{ t: number; vals: Record<string, number> }[]>([]);
  const lastStepRef = useRef(-1);
  const lastSceneRef = useRef("");

  const watchedParams = scene.params.slice(0, 4);

  useEffect(() => {
    if (scene.scene_id !== lastSceneRef.current) {
      lastSceneRef.current = scene.scene_id;
      lastStepRef.current = -1;
      setSamples([]);
    }
  }, [scene.scene_id]);

  useEffect(() => {
    if (!frame || frame.step_index === lastStepRef.current) return;
    lastStepRef.current = frame.step_index;
    setSamples((prev) => {
      const next = [...prev, { t: frame.sim_time_s, vals: { ...frame.params } }];
      return next.length > MAX_SAMPLES ? next.slice(next.length - MAX_SAMPLES) : next;
    });
  }, [frame]);

  const w = 260, h = compact ? 86 : 112;

  return (
    <div data-testid="sim-monitor-panel" className="space-y-2.5 text-xs">
      {(scene.scenarios?.length ?? 0) > 0 && (
        <div className="rounded border border-amber-700/60 bg-amber-950/20 p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-amber-300">
              {compact ? "What If? Experiments" : "Scenarios & Upsets"}
            </span>
            <button onClick={onResetOverrides} className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] text-slate-300 hover:bg-slate-700">
              Reset
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {scene.scenarios!.map((sc) => (
              <button
                key={sc.id}
                data-testid={`scenario-btn-${sc.id}`}
                onClick={() => onApplyScenario(sc)}
                title={sc.description ?? sc.label}
                className="flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900/90 px-2 py-1.5 text-left text-[10.5px] font-medium text-slate-100 hover:border-sky-400 hover:bg-slate-800"
              >
                <span>{sc.icon ?? "⚡"}</span>
                <span className="truncate">{sc.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {watchedParams.length > 0 && (
        <div className="rounded border border-slate-800 bg-slate-950/80 p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-sky-300">Live Trend Recorder</span>
            <span className="font-mono text-[9.5px] text-slate-400">{samples.length} pts</span>
          </div>
          <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded bg-slate-900/90 border border-slate-800">
            <line x1={0} y1={h * 0.25} x2={w} y2={h * 0.25} stroke="#1e293b" strokeWidth={1} />
            <line x1={0} y1={h * 0.5} x2={w} y2={h * 0.5} stroke="#1e293b" strokeWidth={1} />
            <line x1={0} y1={h * 0.75} x2={w} y2={h * 0.75} stroke="#1e293b" strokeWidth={1} />
            {watchedParams.map((p, pi) => {
              if (samples.length < 2) return null;
              const span = Math.max(1e-6, p.max - p.min);
              const pts = samples
                .map((s, si) => {
                  const x = (si / Math.max(1, samples.length - 1)) * w;
                  const norm = Math.max(0, Math.min(1, ((s.vals[p.id] ?? p.value) - p.min) / span));
                  const y = h - 6 - norm * (h - 12);
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(" ");
              return <polyline key={p.id} fill="none" stroke={PEN_COLORS[pi % PEN_COLORS.length]} strokeWidth={1.8} points={pts} />;
            })}
          </svg>
          <div className="grid grid-cols-2 gap-1 text-[9.5px] font-mono">
            {watchedParams.map((p, pi) => {
              const val = frame?.params[p.id] ?? p.value;
              return (
                <div key={p.id} className="flex items-center justify-between rounded bg-slate-900/80 px-1.5 py-0.5">
                  <span className="truncate" style={{ color: PEN_COLORS[pi % PEN_COLORS.length] }}>{p.label}</span>
                  <span className="text-slate-200 ml-1">{val.toFixed(1)}{p.unit}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {frame?.network_flows && Object.keys(frame.network_flows).length > 0 && !compact && (
        <div className="rounded border border-emerald-800/60 bg-emerald-950/20 p-2 space-y-1">
          <div className="text-[10px] font-semibold uppercase text-emerald-300">Live Flow Network Links</div>
          <div className="space-y-0.5 font-mono text-[9.5px]">
            {Object.entries(frame.network_flows).map(([lid, f]) => (
              <div key={lid} className="flex justify-between rounded bg-slate-950/70 px-1.5 py-0.5">
                <span className="text-slate-300">{lid}</span>
                <span className={f >= 0 ? "text-emerald-300" : "text-amber-300"}>{f >= 0 ? "→" : "←"} {Math.abs(f).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
