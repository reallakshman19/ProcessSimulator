import { describe, expect, it } from "vitest";
import hxDemo from "../../examples/demo_hx_thermal_exchange_sun.scene.json";
import { MinimalMp4Muxer, validateSceneIr, verifySceneForExport } from "../../src/macros_test_bridge";

describe("Phase E8 Part 2 (v0.22): Pre-Export Verify Suite & Zero-Dep H.264 ISO-BMFF MP4 Muxer", () => {
  it("verifies full simulation loop, bindings, and all scenario upsets cleanly before export", () => {
    const v = validateSceneIr(hxDemo);
    expect(v.ok).toBe(true);
    if (!v.ok) return;

    const rep = verifySceneForExport(v.scene);
    expect(rep.ok).toBe(true);
    expect(rep.checkedDurationS).toBeGreaterThan(0);
    expect(rep.scenariosChecked).toBe((v.scene.scenarios ?? []).length);
    expect(rep.checks.some((c) => c.code === "SIM_LOOP_OK")).toBe(true);

    // Inject a broken node binding -> verify suite surfaces a warning cleanly
    const broken = JSON.parse(JSON.stringify(v.scene));
    broken.nodes[0].bindings = { field_param: "nonexistent_param_xyz" };
    const rep2 = verifySceneForExport(broken);
    expect(rep2.checks.some((c) => c.code === "BINDING_MISSING_PARAM" && c.severity === "warn")).toBe(true);
  });

  it("muxes H.264 samples into a valid ISO-BMFF .mp4 container (ftyp + mdat + moov/avc1/avcC)", () => {
    const mux = new MinimalMp4Muxer({ width: 1280, height: 720, timescale: 90000 });
    // Minimal synthetic avcC + 3 H.264 NAL frames
    mux.setDecoderDescription(new Uint8Array([0x01, 0x42, 0xe0, 0x1f, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0xe0, 0x1f, 0x01, 0x00, 0x02, 0x68, 0xce]));
    mux.addSample(new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x21]), 1 / 30, true);
    mux.addSample(new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x41, 0x9a, 0x01, 0x02]), 1 / 30, false);
    mux.addSample(new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x41, 0x9a, 0x03, 0x04]), 1 / 30, false);
    expect(mux.sampleCount).toBe(3);

    const mp4 = mux.finalize();
    const ascii = new TextDecoder("latin1").decode(mp4);
    expect(ascii.slice(4, 8)).toBe("ftyp");
    expect(ascii).toContain("isom");
    expect(ascii).toContain("mdat");
    expect(ascii).toContain("moov");
    expect(ascii).toContain("avc1");
    expect(ascii).toContain("avcC");
    expect(ascii).toContain("stts");
    expect(ascii).toContain("stss");
    expect(mp4.byteLength).toBeGreaterThan(400);
  });
});
