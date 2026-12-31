import { describe, expect, it } from "vitest";
import {
  buildMacroChatRepairPrompt,
  buildMacroChatToUxmlPrompt,
  extractJsonPayload,
  preflightAndDryRunMacroJson,
} from "../../src/macros_test_bridge";

describe("Phase E7 Part 2 (v0.21): Grounded AI Chat Prompt Builder & 8-Step Self-Healing Dry-Run Verifier", () => {
  it("grounds chat prompts with live pack macro catalogs, route kinds, and iterative edit context", () => {
    const prompt = buildMacroChatToUxmlPrompt({
      userRequest: "Add a relief valve and a second cooling pump",
      currentMacroAssembly: { schema_version: "macro-assembly-v2", title: "Existing Skid", instances: [{ id: "P-101", macro_id: "pump.centrifugal@1" }] },
    });
    expect(prompt).toContain("macro-assembly-v2");
    expect(prompt).toContain("hx.shell_tube@1");
    expect(prompt).toContain("AVAILABLE ROUTE KINDS:");
    expect(prompt).toContain("EXISTING ASSEMBLY TO EDIT");
    expect(prompt).toContain("Add a relief valve and a second cooling pump");
  });

  it("extracts fenced AI markdown JSON, compiles to UXML-STUDIO-FULL, and passes 8-step TsFallbackEngine dry-run", () => {
    const llmReply = "```json\n" + JSON.stringify({
      schema_version: "macro-assembly-v2",
      title: "Chat Generated HX Loop",
      units: { length: "mm" },
      instances: [
        { id: "P-101", macro_id: "pump.centrifugal@1", pos_mm: [-4000, 0, 0] },
        { id: "E-101", macro_id: "hx.shell_tube@1", place: { relative_to: "P-101", offset_mm: [4200, 600, 0] } },
      ],
      socket_routes: [
        { line_no: "HOT-01", route_kind: "insulated_pipe", from_socket: "P-101.discharge", to_socket: "E-101.shell_in", od_mm: 200 },
      ],
      scenarios: [{ id: "trip", label: "Pump Trip", overrides: { "P-101.speed": 0 } }],
    }) + "\n```";

    expect(extractJsonPayload(llmReply).startsWith("{")).toBe(true);
    const res = preflightAndDryRunMacroJson(llmReply, { dryRunSteps: 8 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.metrics.stepsExecuted).toBe(8);
    expect(res.metrics.simTimeS).toBeGreaterThan(0.1);
    expect(res.metrics.compartmentCount).toBeGreaterThanOrEqual(2);
    expect(res.uxmlXml).toContain('profile="UXML-STUDIO-FULL"');
  });

  it("blocks broken socket references fail-closed and generates a targeted auto-repair prompt", () => {
    const badJson = JSON.stringify({
      schema_version: "macro-assembly-v2",
      title: "Broken Socket Test",
      units: { length: "mm" },
      instances: [{ id: "P-101", macro_id: "pump.centrifugal@1" }],
      socket_routes: [{ line_no: "BAD-1", from_socket: "P-101.discharge", to_socket: "NOPE.nonexistent", od_mm: 150 }],
    });

    const res = preflightAndDryRunMacroJson(badJson);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.diagnostics.some((d) => d.severity === "error")).toBe(true);
    expect(res.repairPrompt).toContain("ERRORS TO FIX:");
    expect(res.repairPrompt).toContain("NOPE.nonexistent");

    const manual = buildMacroChatRepairPrompt("{}", [{ code: "TEST_ERR", message: "Missing title" }]);
    expect(manual).toContain("[TEST_ERR] Missing title");
  });
});
