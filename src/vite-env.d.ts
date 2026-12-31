/// <reference types="vite/client" />

declare module "*wasm/pkg/motion_wasm.js" {
  export default function init(): Promise<void>;
  export class WasmMotionEngine {
    constructor(sceneJson: string);
    step_json(dtS: number): string;
    seek(timeS: number): void;
    reset(): void;
    set_param_override(id: string, value: number): void;
    clear_param_override(id: string): void;
    set_explode_override?(value: number): void;
    copy_particle_slab(): Float32Array;
    copy_node_slab?(): Float32Array;
    node_slot_ids_json?(): string;
  }
}
