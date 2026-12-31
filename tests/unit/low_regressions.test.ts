import { expect, it } from "vitest";
import vessel from "../../examples/demo_vessel_relief_cutaway.scene.json";
import type { SceneIr } from "../../src/contracts/ir";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";
import { MinimalMp4Muxer } from "../../src/export/minimalMp4Muxer";

it("matches motion-core particle lifetimes during blocked-outlet PSV relief", () => {
  const engine = new TsFallbackEngine(structuredClone(vessel) as unknown as SceneIr);
  engine.setParamOverride("outlet_blocked", 1);
  for (const dt of [NaN, Infinity, -1, 0, 5]) engine.step(dt);
  // Reference counts from the native motion-core trace at indices 304 and 504.
  for (let i = 1; i <= 500; i++) {
    const frame = engine.step(0.016);
    if (i === 300 || i === 500) expect(frame.particle_active_count).toBe(391);
  }
});

it("rejects MP4 overflow atomically and permits a late AVC configuration", () => {
  const mux = new MinimalMp4Muxer({ width: 320, height: 180, timescale: 90000 });
  const data = new Uint8Array([0, 0, 0, 1, 101]);
  mux.addSample(data, 25000, true);
  expect(() => mux.addSample(data, 25000, true)).toThrow(/32-bit/);
  expect(() => mux.finalize()).toThrow(/avcC/);
  expect(() => mux.setDecoderDescription(new Uint8Array([1, 2, 3, 4]))).toThrow(/avcC/);
  mux.setDecoderDescription(new Uint8Array([1,66,224,31,255,225,0,4,103,66,224,31,1,0,2,104,206]));
  const bytes = Buffer.from(mux.finalize());
  expect(bytes.readUInt32BE(bytes.indexOf("mvhd") + 20)).toBe(2250000000);
  expect(bytes.readUInt32BE(bytes.indexOf("stsz") + 12)).toBe(1);
});
