/// <reference lib="webworker" />
import type { EngineFrame, SceneIr } from "../contracts/ir";
import { TsFallbackEngine } from "../sim/tsFallbackEngine";

type WasmModule = {
  default: () => Promise<void>;
  WasmMotionEngine: new (json: string) => {
    step_json(dt: number): string; seek(t: number): void; reset(): void;
    set_param_override(id: string, value: number): void; clear_param_override(id: string): void;
    set_explode_override?: (value: number) => void;
    copy_particle_slab(): Float32Array; copy_node_slab?: () => Float32Array; node_slot_ids_json?: () => string;
  };
};

let backend: "RUST_WASM" | "TS_FALLBACK" = "TS_FALLBACK";
let wasmEngine: InstanceType<WasmModule["WasmMotionEngine"]> | null = null;
let tsEngine: TsFallbackEngine | null = null;

async function tryInitWasm(sceneJson: string): Promise<boolean> {
  try {
    const mod = (await import(/* @vite-ignore */ "../wasm/pkg/motion_wasm.js")) as WasmModule;
    await mod.default();
    wasmEngine = new mod.WasmMotionEngine(sceneJson);
    tsEngine = null; backend = "RUST_WASM"; return true;
  } catch { wasmEngine = null; return false; }
}

function emitCurrentFrame(dt: number, nodeSlotIds?: string[]): void {
  if (!wasmEngine && !tsEngine) return;
  const frame: EngineFrame = wasmEngine ? JSON.parse(wasmEngine.step_json(dt)) : tsEngine!.step(dt);
  const slab = wasmEngine ? wasmEngine.copy_particle_slab() : tsEngine!.copyParticleSlab();
  const nodeSlab = wasmEngine ? (wasmEngine.copy_node_slab ? wasmEngine.copy_node_slab() : new Float32Array(0)) : tsEngine!.copyNodeSlab();
  self.postMessage({ type: "FRAME", frame, slab, nodeSlab, nodeSlotIds, backend }, [slab.buffer, nodeSlab.buffer]);
}

let queue: Promise<void> = Promise.resolve();

async function handleMessage(msg: any): Promise<void> {
  if (msg.type === "LOAD") {
    const scene: SceneIr = msg.scene;
    const usedWasm = await tryInitWasm(JSON.stringify(scene));
    let nodeSlotIds: string[] = [];
    if (usedWasm && wasmEngine) nodeSlotIds = wasmEngine.node_slot_ids_json ? JSON.parse(wasmEngine.node_slot_ids_json()) : [];
    else { tsEngine = new TsFallbackEngine(scene); backend = "TS_FALLBACK"; nodeSlotIds = tsEngine.getNodeSlotIds(); }
    self.postMessage({ type: "READY", backend, nodeSlotIds });
    emitCurrentFrame(0, nodeSlotIds);
    return;
  }
  if (msg.type === "STEP") { emitCurrentFrame(msg.dt); return; }
  if (msg.type === "SEEK") { wasmEngine?.seek(msg.timeS); tsEngine?.seek(msg.timeS); }
  else if (msg.type === "RESET") { wasmEngine?.reset(); tsEngine?.reset(); emitCurrentFrame(0); }
  else if (msg.type === "OVERRIDE") { wasmEngine?.set_param_override(msg.id, msg.value); tsEngine?.setParamOverride(msg.id, msg.value); emitCurrentFrame(0); }
  else if (msg.type === "CLEAR_OVERRIDE") { wasmEngine?.clear_param_override(msg.id); tsEngine?.clearParamOverride(msg.id); emitCurrentFrame(0); }
  else if (msg.type === "EXPLODE_OVERRIDE") { const val: number | null = msg.value; wasmEngine?.set_explode_override?.(val === null ? Number.NaN : val); tsEngine?.setExplodeOverride(val); emitCurrentFrame(0); }
}

self.onmessage = (ev: MessageEvent) => {
  queue = queue.then(() => handleMessage(ev.data)).catch((err) => {
    self.postMessage({ type: "ERROR", message: String(err) });
  });
};
