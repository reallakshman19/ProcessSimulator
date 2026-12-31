import { useEffect, useRef, useState } from "react";
import type { EaseKind, Vec3 } from "../contracts/ir";
import { useStudioStore } from "../state/store";

const EASE_OPTIONS: EaseKind[] = [
  "linear",
  "step",
  "smoothstep",
  "ease_in_cubic",
  "ease_out_cubic",
  "ease_in_out_cubic",
  "spring_damped",
];

export function TimelineEditor({
  onSeek,
  cameraPoseRef,
}: {
  onSeek: (timeS: number) => void;
  cameraPoseRef: React.MutableRefObject<{ pos: [number, number, number]; target: [number, number, number] }>;
}) {
  const {
    scene,
    frame,
    snapToGrid,
    selectedKf,
    setSelectedKf,
    moveKeyframe,
    updateKeyframe,
    deleteKeyframe,
    deleteTrack,
    upsertKeyframe,
    captureCameraKeyframes,
    addTrack,
    selectedNodeId,
    explodeOverride,
    captureNodeKeyframe,
    captureExplodeKeyframe,
    captureCutawayBoxKeyframe,
    captureSunKeyframe,
  } = useStudioStore();

  const laneRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [dragState, setDragState] = useState<{ trackId: string; index: number } | null>(null);

  const dur = Math.max(scene?.solver.duration_s ?? 1, 0.1);
  const curT = frame?.sim_time_s ?? 0;

  const clientXToTime = (trackId: string, clientX: number): number => {
    const el = laneRefs.current.get(trackId);
    if (!el) return curT;
    const rect = el.getBoundingClientRect();
    let t = Math.max(0, Math.min(dur, ((clientX - rect.left) / Math.max(rect.width, 1)) * dur));
    if (snapToGrid) t = Math.round(t / 0.05) * 0.05;
    return Math.round(t * 1000) / 1000;
  };

  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const nt = clientXToTime(dragState.trackId, e.clientX);
      moveKeyframe(dragState.trackId, dragState.index, nt);
    };
    const onUp = () => setDragState(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragState, dur, snapToGrid, moveKeyframe]);

  if (!scene) return null;

  const selTrack = selectedKf ? scene.timeline.tracks.find((t) => t.id === selectedKf.trackId) : undefined;
  const selObj = selTrack && selectedKf ? selTrack.keyframes[selectedKf.index] : undefined;

  return (
    <div
      className="border-t border-slate-800 bg-slate-950/95 text-[11px]"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 bg-slate-900">
        <div className="flex items-center gap-2">
          <span className="font-semibold uppercase text-[10px] text-slate-400">Keyframe Tracks</span>
          <button
            onClick={() => captureCameraKeyframes(curT, cameraPoseRef.current.pos, cameraPoseRef.current.target)}
            className="rounded bg-indigo-900/70 px-2 py-0.5 text-[10px] text-indigo-200 hover:bg-indigo-800"
          >
            + Capture Cam KF
          </button>
          {selectedNodeId && (
            <button
              onClick={() => captureNodeKeyframe(selectedNodeId, "position", curT)}
              className="rounded bg-sky-900/70 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-800"
            >
              + {selectedNodeId} Pos KF
            </button>
          )}
<button data-testid="capture-explode-kf-btn" onClick={() => captureExplodeKeyframe(curT, explodeOverride ?? frame?.explode_factor ?? 0)} className="rounded bg-amber-900/70 px-2 py-0.5 text-[10px] text-amber-200">+ Explode KF</button>
          {scene.params[0] && (
            <button
              onClick={() => {
                const p = scene.params[0];
                const tid = addTrack(`param.${p.id}`, "scalar", frame?.params[p.id] ?? p.value);
                if (tid) upsertKeyframe(tid, curT, frame?.params[p.id] ?? p.value);
              }}
              className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
            >
              + {scene.params[0].id} KF
            </button>
          )}
        </div>

        {/* Selected Keyframe Inline Editor */}
        {selTrack && selObj && selectedKf && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            <span className="text-sky-300">{selTrack.target}</span>
            <label>
              t=
              <input
                type="number"
                step={0.05}
                value={selObj.t}
                onChange={(e) => moveKeyframe(selTrack.id, selectedKf.index, parseFloat(e.target.value) || 0)}
                className="ml-0.5 w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5"
              />
            </label>
            <select
              value={selObj.ease}
              onChange={(e) => updateKeyframe(selTrack.id, selectedKf.index, { ease: e.target.value as EaseKind })}
              className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5"
            >
              {EASE_OPTIONS.map((eo) => (
                <option key={eo} value={eo}>{eo}</option>
              ))}
            </select>
            {selTrack.value_type === "scalar" && typeof selObj.v === "number" && (
              <input
                type="number"
                step={0.1}
                value={selObj.v}
                onChange={(e) => updateKeyframe(selTrack.id, selectedKf.index, { v: parseFloat(e.target.value) || 0 })}
                className="w-16 rounded border border-slate-700 bg-slate-900 px-1 py-0.5"
              />
            )}
            {selTrack.value_type === "vec3" && Array.isArray(selObj.v) && (
              <div className="flex gap-1">
                {[0, 1, 2].map((ci) => (
                  <input
                    key={ci}
                    type="number"
                    step={0.1}
                    value={(selObj.v as Vec3)[ci]}
                    onChange={(e) => {
                      const next = [...(selObj.v as Vec3)] as Vec3;
                      next[ci] = parseFloat(e.target.value) || 0;
                      updateKeyframe(selTrack.id, selectedKf.index, { v: next });
                    }}
                    className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5"
                  />
                ))}
              </div>
            )}
            <button
              onClick={() => deleteKeyframe(selTrack.id, selectedKf.index)}
              disabled={selTrack.keyframes.length <= 1}
              className="rounded bg-red-950 px-1.5 py-0.5 text-red-300 disabled:opacity-40"
            >
              Del KF
            </button>
          </div>
        )}
      </div>

      {/* Track Lanes */}
      <div className="max-h-32 overflow-y-auto divide-y divide-slate-800/80">
        {scene.timeline.tracks.length === 0 ? (
          <div className="px-3 py-2 text-slate-500">
            No keyframe tracks yet. Use &ldquo;+ Capture Cam KF&rdquo; or select a node to add motion tracks.
          </div>
        ) : (
          scene.timeline.tracks.map((tr) => (
            <div key={tr.id} className="flex items-center px-3 py-1.5 gap-2">
              <div className="flex w-44 shrink-0 items-center justify-between gap-1">
                <span className="truncate font-mono text-[10px] text-slate-300" title={tr.target}>
                  {tr.target}
                </span>
                <button
                  onClick={() => deleteTrack(tr.id)}
                  className="text-[10px] text-slate-500 hover:text-red-400"
                  title="Delete track"
                >
                  ✕
                </button>
              </div>
              <div
                ref={(el) => {
                  if (el) laneRefs.current.set(tr.id, el);
                  else laneRefs.current.delete(tr.id);
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) onSeek(clientXToTime(tr.id, e.clientX));
                }}
                className="relative h-5 flex-1 rounded bg-slate-900 border border-slate-800 cursor-pointer"
              >
                {/* Playhead line */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-sky-400/80"
                  style={{ left: `${(curT / dur) * 100}%` }}
                />
                {/* Draggable Diamond Keyframes */}
                {tr.keyframes.map((kf, ki) => {
                  const isSel = selectedKf?.trackId === tr.id && selectedKf?.index === ki;
                  return (
                    <button
                      key={`${tr.id}_${ki}`}
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedKf({ trackId: tr.id, index: ki });
                        setDragState({ trackId: tr.id, index: ki });
                      }}
                      title={`${tr.target} @ ${kf.t.toFixed(2)}s (${kf.ease}) — drag to retime`}
                      style={{ left: `${(kf.t / dur) * 100}%` }}
                      className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-ew-resize border ${
                        isSel
                          ? "border-white bg-amber-400 scale-125"
                          : "border-sky-200 bg-sky-500 hover:bg-sky-300"
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
