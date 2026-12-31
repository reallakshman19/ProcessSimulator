import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";

test("offline MP4 presents integrated gauge values before each encode", async ({ page }) => {
  test.setTimeout(90000);
  const scene = JSON.parse(readFileSync("examples/demo_process_network_pid.scene.json", "utf8"));
  scene.solver.duration_s = 0.2;
  scene.annotations[0].param_id = "drum_temp";
  scene.annotations[0].unit = "auditC";
  scene.annotations[0].max = 100;
  await page.goto("./");
  const supported = await page.evaluate(async () => {
    if (!window.VideoEncoder) return false;
    for (const codec of ["avc1.4d002a", "avc1.42001f", "avc1.640028", "avc1.42E01E"]) {
      const result = await VideoEncoder.isConfigSupported({codec, width:1280, height:720, bitrate:8000000, framerate:30});
      if (result.supported) return true;
    }
    return false;
  });
  test.skip(!supported, "WebCodecs H.264 unavailable");
  await page.getByTestId("tab-import").click();
  await page.getByTestId("import-file-input").setInputFiles({
    name:"offline.scene.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(scene)),
  });
  await page.getByTestId("attach-json-btn").click();
  await page.getByTestId("tab-export").click();
  await expect(page.locator('select:has(option[value="deterministic_mp4"])')).toHaveValue("deterministic_mp4");
  await page.evaluate(() => {
    const encode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (frame, options) {
      const text = Array.from(document.querySelectorAll("svg text")).find(el => el.textContent?.includes("auditC"));
      document.body.dataset.gauges = (document.body.dataset.gauges ?? "") + (text?.textContent ?? "missing") + "|";
      encode.call(this, frame, options);
    };
  });
  const download = page.waitForEvent("download", { timeout: 65000 });
  await page.getByTestId("verify-export-mp4-btn").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/deterministic\.mp4$/);
  expect(readFileSync((await file.path())!).length).toBeGreaterThan(500);
  const ref = new TsFallbackEngine(scene);
  const expected: string[] = [];
  for (let i=0, tick=0; i<6; i++) {
    while (tick < Math.floor(i / 30 / .016)) { ref.step(.016); tick++; }
    expected.push(ref.snapshot().params.drum_temp.toFixed(1) + " auditC");
  }
  expect(new Set(expected).size).toBeGreaterThan(1);
  expect(await page.locator("body").getAttribute("data-gauges")).toBe(expected.join("|") + "|");
});
