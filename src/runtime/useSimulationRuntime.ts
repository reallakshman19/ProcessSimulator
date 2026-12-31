import { useCallback, useEffect, useRef } from "react";
import { createOfflinePlayback } from "../sim/offlinePlayback";
import { waitForPresentation } from "./framePresentation";
import { WebAudioEngine } from "../audio/WebAudioEngine";
import type { EngineFrame, SimScenarioSpec, Vec3 } from "../contracts/ir";
import { useStudioStore } from "../state/store";

export interface SimulationRuntimeHandle {
  slabRef: React.MutableRefObject<Float32Array | null>;
  nodeSlabRef: React.MutableRefObject<Float32Array | null>;
  nodeSlotIdsRef: React.MutableRefObject<string[]>;
  frameRef: React.MutableRefObject<EngineFrame | null>;
  cameraPoseRef: React.MutableRefObject<{ pos: Vec3; target: Vec3 }>;
  audioRef: React.MutableRefObject<WebAudioEngine>;
  beginExport: (signal: AbortSignal) => { advanceTo: (t: number) => Promise<void>; close: () => void };
  seek: (timeS: number) => void;
  reset: () => void;
  resetAndPlay: () => void;
  setParamOverride: (id: string, value: number) => void;
  clearParamOverride: (id: string) => void;
  applyScenario: (scenario: SimScenarioSpec) => void;
}

/**
 * Shared zero-React 60 FPS simulation worker & audio lifecycle hook.
 * Allows any number of Audience UI Shells (Pro Studio, Kids Lab, Architect Mode)
 * to drive the exact same Rust/WASM + Three.js engine with zero duplicated boilerplate.
 */
export function useSimulationRuntime(onInitialLoad?: () => void): SimulationRuntimeHandle {
  const scene = useStudioStore((s) => s.scene);
  const rawJson = useStudioStore((s) => s.rawJson);
  const explodeOverride = useStudioStore((s) => s.explodeOverride);

  const exporting = useRef(false);
  const overrides = useRef(new Map<string, number>());
  const workerRef = useRef<Worker | null>(null);
  const slabRef = useRef<Float32Array | null>(null);
  const nodeSlabRef = useRef<Float32Array | null>(null);
  const nodeSlotIdsRef = useRef<string[]>([]);
  const frameRef = useRef<EngineFrame | null>(null);
  const lastUiSyncRef = useRef(0);
  const lastSceneIdRef = useRef<string | null>(null);
  const cameraPoseRef = useRef<{ pos: Vec3; target: Vec3 }>({ pos: [0, 1.0, 14.2], target: [0, 0.2, 0] });
  const audioRef = useRef(new WebAudioEngine());
  const onInitRef = useRef(onInitialLoad);
  onInitRef.current = onInitialLoad;

  useEffect(() => {
    void useStudioStore.getState().hydrateMacroLibrary();
    const worker = new Worker(new URL("../worker/engine.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (ev) => {
      if (exporting.current) return;
      if (ev.data.type === "READY" && Array.isArray(ev.data.nodeSlotIds)) {
        nodeSlotIdsRef.current = ev.data.nodeSlotIds;
        return;
      }
      if (ev.data.type === "FRAME") {
        slabRef.current = ev.data.slab;
        if (ev.data.nodeSlab) nodeSlabRef.current = ev.data.nodeSlab;
        if (Array.isArray(ev.data.nodeSlotIds)) nodeSlotIdsRef.current = ev.data.nodeSlotIds;
        frameRef.current = ev.data.frame;
        const now = performance.now();
        const st = useStudioStore.getState();
        if (!st.playing || now - lastUiSyncRef.current >= 66) {
          lastUiSyncRef.current = now;
          st.setFrame(ev.data.frame, ev.data.backend);
        }
        if (st.scene) audioRef.current.update(st.scene.audio_cues, ev.data.frame.params, st.audioEnabled);
      }
    };

    if (!useStudioStore.getState().scene) {
      onInitRef.current?.();
    } else {
      worker.postMessage({ type: "LOAD", scene: useStudioStore.getState().scene });
    }

    return () => {
      worker.terminate();
      workerRef.current = null;
      audioRef.current.dispose();
    };
  }, []);

  useEffect(() => {
    if (scene && workerRef.current) {
      overrides.current.clear();
      const same = lastSceneIdRef.current === scene.scene_id;
      const keepT = same ? (useStudioStore.getState().frame?.sim_time_s ?? 0) : 0;
      lastSceneIdRef.current = scene.scene_id;
      workerRef.current.postMessage({ type: "LOAD", scene });
      if (same && keepT > 0) {
        workerRef.current.postMessage({ type: "SEEK", timeS: keepT });
        workerRef.current.postMessage({ type: "STEP", dt: 0 });
      }
    }
  }, [rawJson, scene]);

  useEffect(() => {
    workerRef.current?.postMessage({ type: "EXPLODE_OVERRIDE", value: explodeOverride });
  }, [explodeOverride]);

  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const st = useStudioStore.getState();
      if (!exporting.current && st.playing && workerRef.current) {
        workerRef.current.postMessage({ type: "STEP", dt: dt * st.speed });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const seek = useCallback((timeS: number) => {
    workerRef.current?.postMessage({ type: "SEEK", timeS });
    workerRef.current?.postMessage({ type: "STEP", dt: 0 });
  }, []);

  const reset = useCallback(() => {
    overrides.current.clear();
    workerRef.current?.postMessage({ type: "RESET" });
  }, []);

  const resetAndPlay = useCallback(() => {
    overrides.current.clear();
    workerRef.current?.postMessage({ type: "RESET" });
    const st = useStudioStore.getState();
    if (st.scene?.timeline.tracks.some((t) => t.target.startsWith("camera."))) st.setCameraMode("authored");
    st.setPlaying(true);
  }, []);

  const setParamOverride = useCallback((id: string, value: number) => {
    if (Number.isFinite(value)) overrides.current.set(id, value);
    workerRef.current?.postMessage({ type: "OVERRIDE", id, value });
  }, []);

  const clearParamOverride = useCallback((id: string) => {
    overrides.current.delete(id);
    workerRef.current?.postMessage({ type: "CLEAR_OVERRIDE", id });
  }, []);

  const applyScenario = useCallback((sc: SimScenarioSpec) => {
    const st = useStudioStore.getState();
    if (sc.param_overrides) {
      for (const [k, v] of Object.entries(sc.param_overrides)) {
        overrides.current.set(k, v);
        workerRef.current?.postMessage({ type: "OVERRIDE", id: k, value: v });
      }
    }
    if (sc.cutaway_enabled !== undefined) st.updateCutaway({ enabled: sc.cutaway_enabled });
    if (sc.explode_override !== undefined) st.setExplodeOverride(sc.explode_override);
    if (sc.sun_azimuth_deg !== undefined || sc.sun_elevation_deg !== undefined) {
      st.updateLighting({
        preset: "daylight",
        ...(sc.sun_azimuth_deg !== undefined ? { sun_azimuth_deg: sc.sun_azimuth_deg } : {}),
        ...(sc.sun_elevation_deg !== undefined ? { sun_elevation_deg: sc.sun_elevation_deg } : {}),
      });
    }
    st.setPlaying(true);
  }, []);

  const beginExport = useCallback((signal: AbortSignal) => {
    const st = useStudioStore.getState(), source = st.scene;
    if (!source || exporting.current) throw new Error("Export unavailable.");
    const playback = createOfflinePlayback(source, overrides.current);
    playback.engine.setExplodeOverride(st.explodeOverride);
    const slots = playback.engine.getNodeSlotIds();
    exporting.current = true;
    return {
      async advanceTo(t: number) {
        if (useStudioStore.getState().scene !== source) throw new Error("Scene changed during export.");
        const frame = playback.advanceTo(t);
        slabRef.current = playback.engine.copyParticleSlab();
        nodeSlabRef.current = playback.engine.copyNodeSlab();
        nodeSlotIdsRef.current = slots;
        frameRef.current = frame;
        const presented = waitForPresentation(frame, signal);
        st.setFrame(frame, "TS_FALLBACK");
        await presented;
        if (useStudioStore.getState().scene !== source) throw new Error("Scene changed during export.");
      },
      close() {
        exporting.current = false;
        workerRef.current?.postMessage({ type: "STEP", dt: 0 });
      },
    };
  }, []);

  return { beginExport, slabRef, nodeSlabRef, nodeSlotIdsRef, frameRef, cameraPoseRef, audioRef, seek, reset, resetAndPlay, setParamOverride, clearParamOverride, applyScenario };
}
