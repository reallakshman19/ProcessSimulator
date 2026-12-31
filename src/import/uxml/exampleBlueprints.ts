import type { SceneIr } from "../../contracts/ir";
import type { UxmlBlueprintIntentV1 } from "./types";
export const EXAMPLE_BLUEPRINTS: Record<string, { label: string; data: UxmlBlueprintIntentV1 }> = {
  separator_skid: {
    label: "3-Phase Process Drum + Inlet/Relief Piping",
    data: { schema_version: "uxml-blueprint-intent-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE", title: "Horizontal 3-Phase Process Drum Skid", units: { length: "mm", bore: "mm" }, equipment: [{ id: "V-101", name: "Horizontal Drum", kind: "VESSEL_HORIZONTAL", origin: [0, 0, 0], axis: "+X", od_mm: 2800, tan_to_tan_mm: 5200, cutaway: true, nozzles: [{ id: "N1", role: "AXIAL_START", station_frac: 0, clock_deg: 270, od_mm: 273.1, projection_mm: 550 }] }], routes: [{ line_no: "10-P-1001-A1", od_mm: 273.1, start_at: "V-101.N1", legs: [{ dir: "-X", len_mm: 2400 }, { dir: "-Y", len_mm: 1600 }], inline_items: [{ kind: "VALVE", id: "XV-101", at_leg: 0, offset_mm: 550, length_mm: 450, label: "XV-101" }] }] },
  },
};
export const buildModeAPrompt = (b: string) => `Return ONLY valid uxml-blueprint-intent-v1 JSON.\nRequest: ${b.trim() || "Drum + piping"}`;
export const buildModeBDirectorPrompt = (s: SceneIr, b: string) => `Read-only Mode B overlay JSON for ${s.title}.\nBrief: ${b.trim() || "Walkthrough"}`;
