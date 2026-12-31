import type { EngineFrame } from "../contracts/ir";

// Key by frame identity so a previous render cannot release a newer capture.
const pending = new WeakMap<EngineFrame, () => void>();

export function waitForPresentation(frame: EngineFrame, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      pending.delete(frame);
    };
    const abort = () => { cleanup(); reject(new Error("Export cancelled by user.")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Viewport did not present the export frame.")); }, 15000);
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    pending.set(frame, () => { cleanup(); resolve(); });
  });
}

export function acknowledgePresentation(frame: EngineFrame) {
  pending.get(frame)?.();
}
