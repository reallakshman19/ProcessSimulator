import { useState } from "react";
import type { RuleSpec, SceneIr } from "../contracts/ir";
import { useStudioStore } from "../state/store";

type FriendlyPattern = "follows_up" | "follows_down" | "turns_on_high" | "pid_hold";

/**
 * Visual "When -> Then" Cause-and-Effect Rule Builder.
 * Compiles friendly sentence chips directly into standard RuleSpec entries
 * (`linear_map`, `threshold_hysteresis`, `pid`) with full Undo/Redo.
 */
export function WhenThenRuleBuilder({ scene }: { scene: SceneIr }) {
  const commitSceneMutation = useStudioStore((s) => s.commitSceneMutation);
  const [inputId, setInputId] = useState(scene.params[0]?.id ?? "");
  const [outputId, setOutputId] = useState(scene.params[1]?.id ?? scene.params[0]?.id ?? "");
  const [pattern, setPattern] = useState<FriendlyPattern>("follows_up");
  const [thresholdFrac, setThresholdFrac] = useState(0.7);

  if (scene.params.length < 2) {
    return <div className="rounded border border-slate-800 bg-slate-950/60 p-2 text-[10px] text-slate-400">Add at least 2 parameters to build When → Then rules.</div>;
  }

  const addFriendlyRule = () => {
    const pIn = scene.params.find((p) => p.id === inputId) ?? scene.params[0];
    const pOut = scene.params.find((p) => p.id === outputId) ?? scene.params[1];
    if (!pIn || !pOut || pIn.id === pOut.id) return;
    const id = `wt_${Date.now().toString(36).slice(-4)}`;
    let rule: RuleSpec;
    if (pattern === "follows_up") {
      rule = { id, kind: "linear_map", input_param: pIn.id, output_param: pOut.id, in_min: pIn.min, in_max: pIn.max, out_min: pOut.min, out_max: pOut.max };
    } else if (pattern === "follows_down") {
      rule = { id, kind: "linear_map", input_param: pIn.id, output_param: pOut.id, in_min: pIn.min, in_max: pIn.max, out_min: pOut.max, out_max: pOut.min };
    } else if (pattern === "turns_on_high") {
      const hi = pIn.min + (pIn.max - pIn.min) * thresholdFrac;
      const lo = pIn.min + (pIn.max - pIn.min) * Math.max(0.1, thresholdFrac - 0.15);
      rule = { id, kind: "threshold_hysteresis", input_param: pIn.id, output_param: pOut.id, set_high: hi, reset_low: lo, open_time_s: 0.3, close_time_s: 0.5 };
    } else {
      const sp = pIn.min + (pIn.max - pIn.min) * thresholdFrac;
      rule = { id, kind: "pid", input_param: pIn.id, output_param: pOut.id, setpoint: sp, kp: 1.2, ki: 0.35, kd: 0.05, bias: (pOut.min + pOut.max) * 0.5, out_min: pOut.min, out_max: pOut.max, reverse_acting: true };
    }
    commitSceneMutation((d) => { d.rules.push(rule); });
  };

  const deleteRule = (rid: string) => {
    commitSceneMutation((d) => { d.rules = d.rules.filter((r) => r.id !== rid); });
  };

  return (
    <div data-testid="when-then-builder" className="rounded border border-indigo-700/60 bg-indigo-950/20 p-2 space-y-2 text-[10.5px]">
      <div className="font-semibold uppercase text-[10px] text-indigo-300">When → Then Rule Builder</div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <span className="text-slate-400 w-10">When</span>
          <select value={inputId} onChange={(e) => setInputId(e.target.value)} className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px]">
            {scene.params.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-slate-400 w-10">Action</span>
          <select value={pattern} onChange={(e) => setPattern(e.target.value as FriendlyPattern)} className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px]">
            <option value="follows_up">goes UP → target goes UP</option>
            <option value="follows_down">goes UP → target goes DOWN</option>
            <option value="turns_on_high">gets HIGH → trigger ON (switch)</option>
            <option value="pid_hold">drifts → PID holds steady</option>
          </select>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-slate-400 w-10">Then</span>
          <select value={outputId} onChange={(e) => setOutputId(e.target.value)} className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px]">
            {scene.params.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        {(pattern === "turns_on_high" || pattern === "pid_hold") && (
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="text-slate-400">Target Level: {Math.round(thresholdFrac * 100)}%</span>
            <input type="range" min={0.2} max={0.9} step={0.05} value={thresholdFrac} onChange={(e) => setThresholdFrac(parseFloat(e.target.value))} className="w-28 accent-indigo-400" />
          </div>
        )}
        <button data-testid="add-when-then-btn" onClick={addFriendlyRule} disabled={!inputId || !outputId || inputId === outputId} className="w-full rounded bg-indigo-600 py-1 font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">
          + Add Cause &amp; Effect Rule
        </button>
      </div>
      {scene.rules.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-slate-800 max-h-28 overflow-y-auto">
          {scene.rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded bg-slate-950/70 px-1.5 py-0.5 font-mono text-[9.5px]">
              <span className="truncate text-slate-300">{r.input_param ?? "sim"} → <strong className="text-indigo-300">{r.kind}</strong> → {r.output_param}</span>
              <button onClick={() => deleteRule(r.id)} className="text-red-400 hover:text-red-300 pl-1">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
