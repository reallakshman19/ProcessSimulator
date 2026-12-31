import { useEffect, useMemo, useRef, useState } from "react";
import type { WebAudioEngine } from "../audio/WebAudioEngine";
import {
  CanvasVideoRecorder, captureCompositePng, detectRecordingFormats, triggerDownload,
  type RecordingArtifact, type VideoContainerPref,
} from "../export/canvasRecorder";
import { exportDeterministicMp4, probeWebCodecsH264 } from "../export/deterministicMp4Exporter";
import { verifySceneForExport, type SceneVerifyReport } from "../export/sceneVerifyCheck";
import { useStudioStore } from "../state/store";

interface Props {
  viewportRef: React.RefObject<HTMLElement>;
  audioRef: React.MutableRefObject<WebAudioEngine>;
  onResetAndPlay: () => void;
  beginExport?: import("../runtime/useSimulationRuntime").SimulationRuntimeHandle["beginExport"];
}

export function ExportVideoPanel({ viewportRef, audioRef, onResetAndPlay, beginExport }: Props) {
  const { scene, showLabels, audioEnabled, setCameraMode, setPlaying } = useStudioStore();
  const support = useMemo(() => detectRecordingFormats(), []);
  const recorderRef = useRef(new CanvasVideoRecorder());
  const loopTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [webCodecsReady, setWebCodecsReady] = useState(false);
  const [engineMode, setEngineMode] = useState<"deterministic_mp4" | "realtime">("realtime");
  const [container, setContainer] = useState<VideoContainerPref>(support.mp4Mime ? "mp4" : "auto");
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [bitrateMbps, setBitrateMbps] = useState<4 | 8 | 12>(8);
  const [includeSvg, setIncludeSvg] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(false);
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState<{ cur: number; total: number } | null>(null);
  const [verifyReport, setVerifyReport] = useState<SceneVerifyReport | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [lastArtifact, setLastArtifact] = useState<RecordingArtifact | null>(null);

  useEffect(() => {
    void probeWebCodecsH264().then((codec) => {
      if (codec) {
        setWebCodecsReady(true);
        if (beginExport) setEngineMode("deterministic_mp4");
      }
    });
    return () => {
      if (loopTimerRef.current !== null) window.clearTimeout(loopTimerRef.current);
      abortRef.current?.abort();
      if (recorderRef.current.isRecording) void recorderRef.current.stop().catch(() => {});
    };
  }, [beginExport]);

  if (!scene) return null;

  const findCanvasAndSvg = () => {
    const root = viewportRef.current;
    return { canvas: root?.querySelector("canvas") ?? null, svg: root?.querySelector("svg") ?? null };
  };

  const handleRunVerify = (): SceneVerifyReport => {
    const rep = verifySceneForExport(scene);
    setVerifyReport(rep);
    setStatusMsg(rep.ok ? `Verification PASSED (${rep.checkedDurationS.toFixed(1)}s loop, ${rep.scenariosChecked} scenarios).` : "Verification detected errors — fix before MP4 export.");
    return rep;
  };

  const handlePng = async () => {
    setErrorMsg("");
    const { canvas, svg } = findCanvasAndSvg();
    if (!canvas) { setErrorMsg("Viewport canvas not mounted."); return; }
    try {
      const blob = await captureCompositePng(canvas, includeSvg && showLabels ? svg : null, `${scene.scene_id}_snapshot.png`);
      setStatusMsg(`PNG downloaded (${Math.round(blob.size / 1024)} KB).`);
    } catch (e) { setErrorMsg(String(e)); }
  };

  const finishRealtimeRecording = async () => {
    if (loopTimerRef.current !== null) { window.clearTimeout(loopTimerRef.current); loopTimerRef.current = null; }
    try {
      const art = await recorderRef.current.stop();
      setRecording(false);
      setLastArtifact(art);
      const fname = `${scene.scene_id}_${art.fps}fps.${art.extension}`;
      triggerDownload(art.blob, fname);
      setStatusMsg(`Saved ${fname} (${(art.blob.size / 1024).toFixed(1)} KB, ${(art.durationMs / 1000).toFixed(2)}s, ${art.mimeType}).`);
    } catch (e) { setRecording(false); setErrorMsg(String(e)); }
  };

  const startRealtime = (autoStopFullLoop: boolean) => {
    setErrorMsg("");
    const { canvas, svg } = findCanvasAndSvg();
    if (!canvas) { setErrorMsg("Viewport canvas not mounted."); return; }
    try {
      const audioStream = includeAudio && audioEnabled ? audioRef.current.getRecordingStream() : null;
      const picked = recorderRef.current.start(canvas, includeSvg && showLabels ? svg : null, {
        container,
        fps,
        videoBitsPerSecond: bitrateMbps * 1_000_000,
        includeSvgOverlay: includeSvg && showLabels,
        audioStream,
      });
      setRecording(true);
      if (autoStopFullLoop) {
        if ((scene.storyboard?.length ?? 0) > 0) setCameraMode("authored");
        onResetAndPlay();
        setStatusMsg(`Recording full loop (${scene.solver.duration_s.toFixed(1)}s) to ${picked.mimeType}…`);
        loopTimerRef.current = window.setTimeout(() => void finishRealtimeRecording(), Math.round(scene.solver.duration_s * 1000) + 150);
      } else {
        setStatusMsg(`Recording live (${picked.mimeType})…`);
      }
    } catch (e) { setRecording(false); setErrorMsg(String(e)); }
  };

  const handleVerifyAndExportMp4 = async () => {
    setErrorMsg("");
    const rep = handleRunVerify();
    if (!rep.ok) return;

    if (engineMode === "deterministic_mp4" && webCodecsReady && beginExport) {
      const { canvas, svg } = findCanvasAndSvg();
      if (!canvas) { setErrorMsg("Viewport canvas not mounted."); return; }
      const ac = new AbortController();
      abortRef.current = ac;
      setRecording(true);
      const previous = useStudioStore.getState();
      let session: ReturnType<typeof beginExport> | undefined;
      setPlaying(false);
      if ((scene.storyboard?.length ?? 0) > 0) setCameraMode("authored");
      try {
        session = beginExport(ac.signal);
        const res = await exportDeterministicMp4({
          canvas,
          svg: includeSvg && showLabels ? svg : null,
          durationS: scene.solver.duration_s || 10,
          fps,
          bitrateBps: bitrateMbps * 1_000_000,
          seekToTime: session.advanceTo,
          onProgress: (cur, total) => setProgress({ cur, total }),
          signal: ac.signal,
        });
        const fname = `${scene.scene_id}_${res.fps}fps_deterministic.mp4`;
        triggerDownload(res.blob, fname);
        setStatusMsg(`Saved ${fname} (${(res.blob.size / 1024).toFixed(1)} KB, ${res.frameCount} frames, H.264 MP4).`);
      } catch (e) {
        setErrorMsg(String(e));
      } finally {
        session?.close();
        if (useStudioStore.getState().scene === scene) {
          setCameraMode(previous.cameraMode);
          setPlaying(previous.playing);
        }
        setRecording(false);
        setProgress(null);
        abortRef.current = null;
      }
      return;
    }

    startRealtime(true);
  };

  const downloadSidecar = () => {
    if (!lastArtifact) return;
    const meta = {
      scene_id: scene.scene_id,
      title: scene.title,
      provenance: scene.provenance,
      scope_notice: scene.scope_notice,
      recorded_utc: new Date().toISOString(),
      mime_type: lastArtifact.mimeType,
      extension: lastArtifact.extension,
      width: lastArtifact.width,
      height: lastArtifact.height,
      fps: lastArtifact.fps,
      duration_ms: lastArtifact.durationMs,
      bytes: lastArtifact.blob.size,
      included_svg_overlay: lastArtifact.includedSvgOverlay,
      included_audio: lastArtifact.includedAudio,
    };
    triggerDownload(new Blob([JSON.stringify(meta, null, 2)], { type: "application/json" }), `${scene.scene_id}_recording.meta.json`);
  };

  return (
    <div data-testid="export-video-panel" className="space-y-3 text-xs">
      <div className="rounded border border-sky-800/60 bg-sky-950/20 p-2 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase text-sky-300">1. Pre-Export Run &amp; Check</span>
          <button data-testid="verify-scene-export-btn" onClick={handleRunVerify} className="rounded border border-sky-500/60 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-900/50">
            🔍 Verify Scene
          </button>
        </div>
        {verifyReport && (
          <div data-testid="verify-scene-report" className={`rounded border p-1.5 text-[10px] space-y-0.5 ${verifyReport.ok ? "border-emerald-600/60 bg-emerald-950/30 text-emerald-200" : "border-red-600/60 bg-red-950/30 text-red-200"}`}>
            {verifyReport.checks.map((c, i) => (
              <div key={i}>
                <strong>{c.severity === "pass" ? "✓" : c.severity === "warn" ? "⚠" : "✕"} {c.code}:</strong> {c.message}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
        <div className="text-[10px] font-bold uppercase text-emerald-400">2. MP4 Video Settings</div>
        <div className="flex items-center justify-between">
          <span>Encoder</span>
          <select value={engineMode} onChange={(e) => setEngineMode(e.target.value as "deterministic_mp4" | "realtime")} className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px]">
            <option value="deterministic_mp4" disabled={!webCodecsReady || !beginExport}>Deterministic H.264 MP4 {webCodecsReady ? "(0 Drops)" : "(N/A)"}</option>
            <option value="realtime">Real-Time Recorder ({support.mp4Mime ? "MP4/WebM" : "WebM"})</option>
          </select>
        </div>
        <div className="flex items-center justify-between">
          <span>Container</span>
          <select data-testid="rec-container-select" value={container} onChange={(e) => setContainer(e.target.value as VideoContainerPref)} disabled={engineMode === "deterministic_mp4"} className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px] disabled:opacity-50">
            <option value="auto">Auto ({support.preferredExt?.toUpperCase() ?? "N/A"})</option>
            <option value="webm" disabled={!support.webmMime}>WebM (VP9/VP8)</option>
            <option value="mp4" disabled={!support.mp4Mime}>MP4 (H.264/AV1)</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-between rounded bg-slate-900 px-2 py-1">
            <span>FPS</span>
            <select value={fps} onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)} className="bg-transparent font-mono text-sky-300">
              <option value={24}>24</option><option value={30}>30</option><option value={60}>60</option>
            </select>
          </label>
          <label className="flex items-center justify-between rounded bg-slate-900 px-2 py-1">
            <span>Bitrate</span>
            <select value={bitrateMbps} onChange={(e) => setBitrateMbps(Number(e.target.value) as 4 | 8 | 12)} className="bg-transparent font-mono text-sky-300">
              <option value={4}>4 Mbps</option><option value={8}>8 Mbps</option><option value={12}>12 Mbps</option>
            </select>
          </label>
        </div>
        <div className="flex gap-3 text-[10.5px]">
          <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={includeSvg} onChange={(e) => setIncludeSvg(e.target.checked)} /><span>Burn Labels/Gauges</span></label>
          {engineMode === "realtime" && <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={includeAudio} onChange={(e) => setIncludeAudio(e.target.checked)} /><span>Audio</span></label>}
        </div>

        <button
          data-testid="verify-export-mp4-btn"
          disabled={recording}
          onClick={() => void handleVerifyAndExportMp4()}
          className="w-full rounded bg-emerald-600 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          🎬 Verify &amp; Save Full Loop MP4 ({scene.solver.duration_s.toFixed(1)}s)
        </button>

        {progress && (
          <div className="space-y-1">
            <div className="flex justify-between font-mono text-[10px] text-cyan-300">
              <span>Encoding H.264 MP4…</span>
              <span>{progress.cur} / {progress.total}</span>
            </div>
            <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-400" style={{ width: `${Math.round((progress.cur / Math.max(1, progress.total)) * 100)}%` }} />
            </div>
            <button onClick={() => abortRef.current?.abort()} className="w-full rounded border border-red-500/70 bg-red-950/60 py-1 text-[10px] text-red-200">Cancel Export</button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-800">
          {!recording ? (
            <>
              <button data-testid="record-live-btn" disabled={!support.mediaRecorderAvailable} onClick={() => startRealtime(false)} className="rounded border border-slate-700 bg-slate-800 py-1 hover:border-sky-400 disabled:opacity-40">● Live</button>
              <button data-testid="record-loop-btn" disabled={!support.mediaRecorderAvailable} onClick={() => startRealtime(true)} className="rounded border border-slate-700 bg-slate-800 py-1 hover:border-sky-400 disabled:opacity-40">● RT Loop</button>
            </>
          ) : (
            <button data-testid="record-stop-btn" onClick={() => void finishRealtimeRecording()} className="col-span-2 rounded bg-red-600 py-1 font-semibold text-white animate-pulse">⏹ Stop &amp; Save</button>
          )}
          <button data-testid="snapshot-png-btn" onClick={() => void handlePng()} className="rounded border border-slate-700 bg-slate-800 py-1 hover:border-sky-400">📷 PNG</button>
        </div>
      </div>

      {statusMsg && (
        <div data-testid="export-video-status" className="rounded border border-slate-800 bg-slate-950 p-2 text-[10.5px] text-emerald-300">
          <div data-testid="record-status">{statusMsg}</div>
        </div>
      )}
      {errorMsg && <div data-testid="record-error" className="rounded border border-red-600/60 bg-red-950/50 p-2 text-[10.5px] text-red-200">{errorMsg}</div>}
      {lastArtifact && (
        <div className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-1.5 text-[10px] text-slate-400">
          <div className="font-mono text-sky-300">Last: {lastArtifact.width}x{lastArtifact.height} @ {lastArtifact.fps}fps ({lastArtifact.mimeType})</div>
          <button onClick={downloadSidecar} className="w-full rounded bg-slate-800 py-1 text-[10px] text-slate-200 hover:bg-slate-700">
            Download Provenance Sidecar (.meta.json)
          </button>
        </div>
      )}
    </div>
  );
}
