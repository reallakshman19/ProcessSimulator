import type { SceneIr } from "../contracts/ir";
import { TsFallbackEngine } from "./tsFallbackEngine";

/** A private, monotonic solver for one export. Never seek the live engine. */
export function createOfflinePlayback(scene: SceneIr, overrides: ReadonlyMap<string, number> = new Map()) {
  const engine = new TsFallbackEngine(scene);
  for (const [id, value] of overrides) engine.setParamOverride(id, value);
  const dt = scene.solver.fixed_dt_s;
  let tick = 0;
  return {
    engine,
    advanceTo(time: number) {
      if (!Number.isFinite(time) || time < 0 || time > scene.solver.duration_s) throw new Error("Invalid export time.");
      // Derive the tick from absolute time so fractional frames never accumulate drift.
      const target = Math.floor(time / dt + 1e-9);
      if (target < tick) throw new Error("Export frames must be ordered.");
      while (tick < target) {
        const next = engine.step(dt);
        tick++;
        if (next.status !== "OK" || next.step_index !== tick) throw new Error("Offline solver halted at tick " + tick);
      }
      return engine.snapshot();
    },
  };
}
