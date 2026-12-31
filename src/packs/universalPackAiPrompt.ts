export function buildUniversalPackAiPrompt(domainIdea: string): string {
  const idea = domainIdea.trim() || "Data Center Liquid Cooling Loop";
  return [
    `Generate a 100% declarative, valid JSON UniversalPackV1 (.cmspack.json) for CutawayMotionStudio covering: "${idea}".`,
    `Return ONLY raw JSON (no markdown fences, no commentary) matching these exact rules:`,
    `1. Root fields: "schema_version": "universal-pack-v1", "id": lowercase-kebab-slug, "version": "1.0.0", "label", "icon", "description", "audiences": ["studio", "architect", "kids"].`,
    `2. "route_profiles": array of declarative connectors with { kind, label, path_mode ("orthogonal_fillet"|"catmull_sag"|"twin_parallel"|"straight"), section_kind ("tube"|"rect_box"|"jacketed_tube"), color ("#RRGGBB"), flow_stripe: true, flow_color ("#RRGGBB"), flow_speed, default_link: { kind ("flow"|"heat_transfer"), conductance, one_way, delay_s } }.`,
    `3. "socket_compat_rules": array of { id, from_roles: [...], to_roles: [...], default_route_kind, bidirectional: true }.`,
    `4. "colormaps": array of { id, label, unit, minDefault, maxDefault, stops: [{ t: 0..1, hex: "#RRGGBB" }] }.`,
    `5. "export_templates": array of { id, label, format ("csv_table"|"html_card"), sections: ["params","compartments","links","scenarios"] }.`,
    `6. "geom_macros" (optional): array of macro-geom-v1 objects with parts[] and typed sockets{}.`,
    `7. "presets": at least 1 runnable "kind": "ir" scene with schema_version "motion-scene-ir-v1", sim_network (compartments + links, using heat_transfer where appropriate), params, rules (pid / expr), scenarios, cutaway, materials, and nodes with bindings.field_param + bindings.compartment_id / bindings.link_id.`,
    `8. Use strictly safe math expressions in rules (sin, cos, sqrt, min, max, clamp, abs, sun_factor, sim_time_s, dt) — never JavaScript code.`,
  ].join("\n");
}
