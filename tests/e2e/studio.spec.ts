import { expect, test } from "@playwright/test";
import path from "node:path";
const ASSETS_DIR = path.resolve(process.cwd(), "examples", "sample_assets");

test.describe("CutawayMotionStudio v0.9 — Unified Dual-Macro Skid + Socket Router Subpath E2E", () => {
  test("1. Boots cleanly into Pump-to-Drum Dual-Macro Skid under /nested/studio/ with zero COOP/COEP headers", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    const resp = await page.goto("./");
    expect(resp?.status()).toBe(200);
    expect(resp?.headers()["cross-origin-opener-policy"]).toBeUndefined();
    expect(resp?.headers()["cross-origin-embedder-policy"]).toBeUndefined();
    await expect(page.getByTestId("hud-scene-title")).toContainText("Pump-to-Drum Process Skid");
    await expect(page.getByTestId("engine-badge")).toContainText(/ENGINE: (RUST_WASM|TS_FALLBACK)/);
    await expect(page.locator("canvas")).toBeVisible();
    expect(errors).toEqual([]);
  });
  test("2. Live Parametric Macro Inputs & Visual Socket-to-Socket Pipe Routing in Auth tab", async ({ page }) => {
    await page.goto("./");
    await page.getByTestId("tab-author").click();
    await expect(page.getByTestId("live-macro-inspector")).toBeVisible();
    await page.getByTestId("route-from-select").selectOption("V-101.vapor_outlet");
    await page.getByTestId("route-to-select").selectOption("P-301.suction");
    await page.getByTestId("auto-route-sockets-btn").click();
    await expect(page.getByTestId("hierarchy-tree")).toContainText("Pipe Route: LINE-2");
    await page.getByTestId("undo-btn").click();
    await expect(page.getByTestId("hierarchy-tree")).not.toContainText("Pipe Route: LINE-2");
  });
  test("3. Persistent User Macro Library imports custom .macro.json", async ({ page }) => {
    await page.goto("./");
    await page.getByTestId("tab-ai").click();
    await page.getByTestId("macro-library-panel").locator("summary").click();
    await page.getByTestId("import-macro-pack-input").setInputFiles(path.join(ASSETS_DIR, "basket_strainer.macro.json"));
    await expect(page.getByTestId("macro-library-panel")).toContainText("GEOM: custom.basket_strainer@1");
  });
  test("4. Multi-Entity UXML import parses cleanly (with UNKNOWN proxy) + 1-Step Undo", async ({ page }) => {
    await page.goto("./");
    await page.getByTestId("preset-select").selectOption("blank");
    await page.getByTestId("tab-import").click();
    await page.getByTestId("import-file-input").setInputFiles(path.join(ASSETS_DIR, "wt01_multi_entity_sample.uxml"));
    await expect(page.getByTestId("import-ready-card")).toContainText("TOPOLOGY_NATIVE_NODES");
    await expect(page.getByTestId("uxml-entity-breakdown")).toContainText("UNKNOWN_PROXY:1");
    await page.getByTestId("attach-asset-btn").click();
    await page.getByTestId("tab-author").click();
    await expect(page.getByTestId("hierarchy-tree")).toContainText("UXML: wt01_multi_entity_sample.uxml");
    await page.getByTestId("undo-btn").click();
    await expect(page.getByTestId("hierarchy-tree")).not.toContainText("UXML: wt01_multi_entity_sample.uxml");
  });
  test("5. Fail-closed Dual-Macro validation blocks broken socket references", async ({ page }) => {
    await page.goto("./");
    await page.getByTestId("tab-ai").click();
    const ta = page.getByTestId("ai-blueprint-textarea");
    await ta.fill((await ta.inputValue()).replace("V-101.inlet", "V-101.nonexistent"));
    await page.getByTestId("dual-macro-preflight-btn").click();
    await expect(page.getByTestId("ai-blueprint-diags")).toContainText(/UNKNOWN_(ROUTE|GEOM)_SOCKET/);
  });

  test("6. Universal Dynamic Table edits FV-401 tag, flange height, stem elevation batch shift, and supports 1-step Undo", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("preset-select").selectOption("valve");
    await page.getByTestId("toggle-dynamic-table-btn").click();
    await expect(page.getByTestId("universal-dynamic-table")).toBeVisible();

    // Rename FV-401 in Tags & Gauges
    await page.getByTestId("table-tab-annotations").click();
    const fvInput = page.locator('[data-testid="cell-gauge_cv-text"]');
    await fvInput.fill("FV-999");
    await fvInput.press("Enter");
    await expect(page.locator("svg")).toContainText("FV-999");

    // Undo restores FV-401
    await page.getByTestId("undo-btn").click();
    await expect(page.locator("svg")).toContainText("FV-401");

    // Shorten outlet_flange geom.height in Nodes tab
    await page.getByTestId("table-tab-nodes").click();
    const flangeH = page.getByTestId("cell-outlet_flange-geom_height");
    await flangeH.fill("0.28");
    await flangeH.press("Enter");

    // Batch elevate stem_assembly keyframes in Timeline tab
    await page.getByTestId("table-tab-timeline").click();
    await page.getByTestId("batch-shift-target-input").fill("node.stem_assembly");
    await page.getByTestId("batch-shift-dy").fill("0.5");
    await page.getByTestId("table-batch-shift-kf-btn").click();

    await page.getByTestId("tab-json").click();
    const irVal = await page.getByTestId("json-ir-textarea").inputValue();
    expect(irVal).toContain("0.28");
    expect(errors).toEqual([]);
  });

  test("7. Sim Network + PID table editing and AI macro-operations-v1 execution", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("preset-select").selectOption("proc_net");
    await page.getByTestId("toggle-dynamic-table-btn").click();
    await page.getByTestId("table-tab-network").click();
    await page.getByTestId("table-subtab-links").click();
    const cond = page.getByTestId("cell-L_INLET-conductance");
    await cond.fill("6.5");
    await cond.press("Enter");

    // Apply incremental AI macro-operations-v1 JSON payload
    await page.getByTestId("tab-ai").click();
    await page.getByTestId("ai-blueprint-textarea").fill(
      JSON.stringify({
        schema_version: "macro-operations-v1",
        operations: [{ op: "set_cutaway", patch: { enabled: true, mode: "box", box_min: [-4, -2, -3], box_max: [4, 5, 2] } }],
      })
    );
    await page.getByTestId("dual-macro-compile-load-btn").click();
    await expect(page.getByTestId("ai-status-msg")).toContainText("Applied Macro/Ops");

    // Switch to Kids STEM Lab shell and back
    await page.getByTestId("switch-to-kids-btn").click();
    await expect(page.getByTestId("kids-app-shell")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("8. Two-Stage Agent Pipeline imports 3-Phase Separator Model (1) + Benchmark Kinetics/Lighting/Camera Ops (2) and animates cleanly", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("tab-ai").click();
    await page.getByTestId("ai-mode-twostage-btn").click();

    await page.getByTestId("two-stage-load-model-btn").click();
    await expect(page.getByTestId("ai-status-msg")).toContainText("Loaded Stage (1) Model");

    await page.getByTestId("two-stage-apply-ops-btn").click();
    await expect(page.getByTestId("hud-scene-title")).toContainText("3-Phase Separator Process Flow & PSV Relief");
    await expect(page.getByTestId("flow-arrow-ann_gas_flow")).toBeVisible();
    await expect(page.locator("svg")).toContainText("INLET BAFFLE");
    await expect(page.locator("svg")).toContainText("PI-101");
    await expect(page.locator("svg")).toContainText("LC");

    // Verify 2-Stage one-click Import (1) + (2) & Play button as well
    await page.getByTestId("two-stage-run-btn").click();
    await expect(page.getByTestId("ai-status-msg")).toContainText("2-Stage Complete:");
    expect(errors).toEqual([]);
  });

  test("9. Phase E6 Universal Pack Manager installs starter .cmspack.json & switches into Architect BIM Shell", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("open-pack-manager-btn").click();
    await expect(page.getByTestId("pack-manager-modal")).toBeVisible();
    const starter = page.getByTestId("install-starter-universal-foundation");
    const response = page.waitForResponse("**/packs/universal-foundation.cmspack.json");
    await starter.click();
    expect((await response).status()).toBe(200);
    // Installation also fingerprints the pack and waits for IndexedDB persistence.
    await expect(page.getByTestId("pack-manager-status")).toContainText(
      'Installed "Universal Foundation Primitives"', { timeout: 15_000 },
    );
    await expect(starter).toContainText("Reinstall / Load");
    await page.getByTestId("close-pack-manager-btn").click();

    await page.getByTestId("switch-to-architect-btn").click();
    await expect(page.getByTestId("architect-app-shell")).toBeVisible();
    await page.getByTestId("arch-to-studio-btn").click();
    await expect(page.getByTestId("studio-app-shell")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("10. Phase E7 AI Chat->UXML executes 8-step dry-run verifier and loads Heated Water HX PID Skid", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("tab-ai").click();
    await page.getByTestId("ai-mode-chat-uxml-btn").click();
    await expect(page.getByTestId("ai-chat-uxml-panel")).toBeVisible();
    await page.getByTestId("chat-dryrun-btn").click();
    await expect(page.getByTestId("chat-dryrun-metrics")).toContainText("8 steps");
    await page.getByTestId("chat-load-sim-btn").click();
    await expect(page.getByTestId("hud-scene-title")).toContainText("Heated Water HX Skid with PID Cooling Control");
    expect(errors).toEqual([]);
  });

  test("11. Phase E8 Enrich UXML multimodal Chat->UXML merges UxmlSimOverlayV1 onto CEG .uxml and simulates", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("tab-ai").click();
    await page.getByTestId("ai-mode-chat-uxml-btn").click();
    await page.getByTestId("chat-input-mode-uxml").click();
    await page.getByTestId("chat-source-uxml-input").setInputFiles(path.join(ASSETS_DIR, "wt01_multi_entity_sample.uxml"));
    await expect(page.getByTestId("uxml-digest-card")).toContainText("200-WT01-A");

    // Trigger a macro dry-run error first to verify clearing stale repair box on valid UxmlSimOverlayV1
    await page.getByTestId("chat-uxml-json").fill('{"schema_version":"macro-assembly-v2"}');
    await page.getByTestId("chat-dryrun-btn").click();
    await expect(page.getByTestId("chat-repair-box")).toBeVisible();

    const overlayJson = JSON.stringify({
      schema_version: "uxml-sim-overlay-v1",
      title: "WT01 Enriched E8 Test",
      params: [
        { id: "valv_open", label: "Gate Valve Opening", unit: "x", value: 1, min: 0, max: 1, step: 0.05, provenance: "external_reference", control: "slider" },
        { id: "wt01_temp", label: "Line Temp", unit: "C", value: 250, min: 20, max: 300, provenance: "external_reference", control: "readonly" },
      ],
      sim_compartments: [
        { id: "src", label: "Header", capacity: 100, initial_inventory: 85, potential_min: 0, potential_max: 20, is_boundary: true, scalars: { temp: 250 } },
        { id: "wt01", label: "200-WT01-A", capacity: 80, initial_inventory: 50, potential_min: 0, potential_max: 20, scalars: { temp: 250 }, scalar_params: { temp: "wt01_temp" } },
      ],
      sim_links: [
        { id: "L1", from_compartment: "src", to_compartment: "wt01", conductance: 4.0, opening_param: "valv_open", one_way: true },
      ],
      component_bindings: [
        { targetKind: "pipelineRef", targetId: "200-WT01-A", bindings: { compartment_id: "wt01", field_param: "wt01_temp", field_colormap: "thermal", field_min: 20, field_max: 260, field_strength: 0.7 } },
        { targetKind: "componentId", targetId: "VALV-01", bindings: { link_id: "L1", rotate_param: "valv_open", rotate_axis: "y", rotate_scale_deg: 360 } },
      ],
      scenarios: [
        { id: "shut", label: "Close Valve", param_overrides: { valv_open: 0 } },
      ],
    });
    await page.getByTestId("chat-uxml-json").fill(overlayJson);
    await page.getByTestId("chat-load-sim-btn").click();
    await expect(page.getByTestId("chat-repair-box")).toBeHidden();
    await expect(page.getByTestId("chat-uxml-status")).toContainText("Loaded & simulating enriched UXML");
    await expect(page.getByTestId("hud-scene-title")).toContainText("wt01_multi_entity_sample_live");
    expect(errors).toEqual([]);
  });

  test("12. Phase E8 Export tab Verify Scene reports pass checks and Sim Health", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    await page.goto("./");
    await page.getByTestId("preset-select").selectOption("skid");
    await page.getByTestId("tab-export").click();
    await expect(page.getByTestId("export-video-panel")).toBeVisible();
    await page.getByTestId("verify-scene-export-btn").click();
    await expect(page.getByTestId("verify-scene-report")).toContainText("IR_SCHEMA_OK");
    await expect(page.getByTestId("verify-scene-report")).toContainText("BINDINGS_OK");
    await expect(page.getByTestId("verify-scene-report")).toContainText("SIM_LOOP_OK");
    await expect(page.getByTestId("export-video-status")).toContainText("Verification PASSED");
    expect(errors).toEqual([]);
  });
});
