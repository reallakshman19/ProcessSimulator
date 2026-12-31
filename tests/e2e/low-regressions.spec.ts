import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test("AI repair and pack diagnostics belong to the active input", async ({ page }) => {
  test.setTimeout(90000);
  const t = (key: string) => page.getByTestId(key);
  await page.goto("./");
  await t("tab-ai").click();
  await t("ai-mode-chat-uxml-btn").click();
  await t("chat-uxml-json").fill("{");
  await t("chat-dryrun-btn").click();
  await expect(t("chat-repair-box")).toBeVisible();
  for (const mode of ["image", "uxml", "text"]) {
    await t("chat-input-mode-" + mode).click();
    await expect(t("chat-repair-box")).toBeHidden();
  }
  await t("chat-uxml-json").fill("{");
  await t("chat-dryrun-btn").click();
  await expect(t("chat-repair-box")).toBeVisible();
  await t("chat-uxml-json").fill("{}");
  await expect(t("chat-repair-box")).toBeHidden();
  await t("open-pack-manager-btn").click();
  await t("pack-tab-import").click();
  await t("pack-paste-textarea").fill("{");
  await t("install-pasted-pack-btn").click();
  await expect(t("pack-manager-status")).toContainText(/invalid JSON/i);
  await t("pack-tab-publish").click();
  await expect(t("pack-manager-status")).toBeHidden();
});

test("254-node scene responds to four pointer undo/redo pairs", async ({ page }) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(18000);
  await page.setViewportSize({ width: 1600, height: 950 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const t = (key: string) => page.getByTestId(key);
  await page.goto("./");
  await expect(t("engine-badge")).toContainText(/RUST_WASM|TS_FALLBACK/, { timeout: 18000 });
  await t("tab-import").click();
  const title = t("hud-scene-title");
  const original = await title.innerText();
  const scene = JSON.parse(readFileSync("examples/demo_vessel_relief_cutaway.scene.json", "utf8"));
  scene.title = "Audit 240 meshes";
  scene.solver.particle_capacity = 20000;
  const node = scene.nodes.find((n: { kind: string }) => n.kind !== "group");
  for (let i = 0; i < 240; i++) {
    scene.nodes.push({ ...node, id: "extra" + i, parent_id: null,
      position: [i % 20 - 10, Math.floor(i / 20) - 6, -4], scale: [.08, .08, .08] });
  }
  await t("import-file-input").setInputFiles({
    name: "heavy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(scene)),
  });
  await expect(t("import-json-ready-card")).toContainText("254 nodes", { timeout: 18000 });
  await t("attach-json-btn").click({ timeout: 18000 });
  await expect(title).toHaveText(scene.title, { timeout: 18000 });
  for (let i = 0; i < 4; i++) {
    await t("undo-btn").click({ timeout: 18000 });
    await expect(title).toHaveText(original, { timeout: 18000 });
    await t("redo-btn").click({ timeout: 18000 });
    await expect(title).toHaveText(scene.title, { timeout: 18000 });
  }
  expect(errors).toEqual([]);
});
