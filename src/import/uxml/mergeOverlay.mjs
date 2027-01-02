// Both the command line and Studio use the same merge policy. A list is a
// set of edits, never a request to delete records absent from the overlay.
const sections = [
  ["materials", "materials"], ["sceneNodes", "extra_nodes"], ["params", "params"], ["rules", "rules"], ["joints", "joints"],
  ["simCompartments", "sim_compartments"], ["simLinks", "sim_links"],
  ["componentBindings", "component_bindings"], ["scenarios", "scenarios"],
  ["emitters", "emitters"], ["colliders", "colliders"], ["annotations", "annotations"],
  ["audioCues", "audio_cues"], ["storyboard", "storyboard"], ["timelineTracks", "timeline_tracks"],
];

function record(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected a record at " + path);
  return value;
}

function id(value, path) {
  if (typeof value !== "string" || !value.trim() || ["__proto__", "constructor", "prototype"].includes(value))
    throw Error("Invalid identifier at " + path);
  return value;
}

function upsert(name, base = [], edits = []) {
  const result = new Map();
  for (const rows of [base, edits]) {
    if (!Array.isArray(rows)) throw Error("Expected an array at " + name);
    const seen = new Set();
    for (const row of rows) {
      record(row, name);
      const binding = name === "componentBindings";
      const key = binding
        ? JSON.stringify([id(row.targetKind, name), id(row.targetId, name)])
        : id(row.id, name);
      if (seen.has(key)) throw Error("Duplicate " + name + " identifier " + key);
      seen.add(key);
      const previous = result.get(key);
      const next = { ...previous, ...row };
      if (binding) next.bindings = { ...previous?.bindings, ...(row.bindings === undefined ? {} : record(row.bindings, name)) };
      for (const field of ["param_overrides", "scalars", "scalar_sources", "scalar_params", "scalar_source_params"]) {
        if (Object.hasOwn(row, field)) next[field] = { ...previous?.[field], ...record(row[field], field) };
      }
      result.set(key, next);
    }
  }
  return [...result.values()];
}

function validateReferences(graph) {
  const ids = list => new Set((list ?? []).map(row => row.id));
  const params = ids(graph.params), links = ids(graph.simLinks), compartments = ids(graph.simCompartments);
  const targets = new Map([
    ["componentId", ids(graph.components)],
    ["nodeId", ids(graph.sceneNodes)],
    ["pipelineRef", new Set(graph.components.map(c => c.pipelineRef || "UNASSIGNED"))],
    ["assemblyId", new Set(graph.components.map(c => c.rawAttributes?.["ASSEMBLY-ID"]))],
  ]);
  function requireRef(index, name, value) {
    if (!index?.has(id(value, name))) throw Error("Unknown " + name + " reference " + value);
  }
  for (const link of graph.simLinks) {
    requireRef(compartments, "from_compartment", link.from_compartment);
    requireRef(compartments, "to_compartment", link.to_compartment);
  }
  for (const binding of graph.componentBindings) {
    requireRef(targets.get(binding.targetKind), binding.targetKind, binding.targetId);
    const values = binding.bindings ?? {};
    if ("compartment_id" in values) requireRef(compartments, "compartment_id", values.compartment_id);
    if ("link_id" in values) requireRef(links, "link_id", values.link_id);
  }
  for (const scenario of graph.scenarios) {
    for (const key of Object.keys(scenario.param_overrides ?? {})) requireRef(params, "param_overrides", key);
  }
  for (const rule of graph.rules) {
    requireRef(params, "output_param", rule.output_param);
    if (rule.kind === "expr" && typeof rule.expression !== "string") throw Error("Expected a rule expression.");
  }
  for (const group of [graph.simLinks, graph.simCompartments, graph.rules, graph.joints,
    graph.annotations, graph.emitters, graph.audioCues, graph.componentBindings.map(row => row.bindings ?? {})]) {
    for (const row of group ?? []) {
      for (const [field, value] of Object.entries(row)) {
        if ((field.endsWith("_param") || field === "param_id") && value !== undefined) requireRef(params, field, value);
        if (field === "scalar_params" || field === "scalar_source_params") {
          for (const param of Object.values(value)) requireRef(params, field, param);
        }
      }
    }
  }
}

// Disallow data that the reader would reject or JSON.stringify would silently change.
function checkJson(value, depth = 0) {
  if (depth > 64) throw Error("Overlay is nested too deeply.");
  if (typeof value === "number" && !Number.isFinite(value)) throw Error("Nonfinite overlay number.");
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key)) throw Error("Reserved overlay key " + key);
      checkJson(child, depth + 1);
    }
  }
}

export function mergeOverlay(base, overlay) {
  checkJson(overlay);
  if (overlay?.schema_version !== "uxml-sim-overlay-v1") throw Error("Expected uxml-sim-overlay-v1.");
  if (!Array.isArray(overlay.params) || !overlay.params.length) throw Error("Overlay requires at least one parameter.");
  if (overlay.duration_s !== undefined && (!Number.isFinite(overlay.duration_s) || overlay.duration_s <= 0))
    throw Error("Invalid duration_s.");
  // Preserve existing solver settings and the initial enrichment time on replay.
  const graph = structuredClone(base);
  overlay = structuredClone(overlay);
  graph.schemaVersion = "uxml-scene-v2";
  graph.profile = "UXML-STUDIO-FULL";
  const header = graph.header;
  if (overlay.title) header.title = overlay.title;
  if (overlay.description) header.description = overlay.description;
  if (overlay.scope_notice) header.scopeNotice = overlay.scope_notice;
  header.enrichedBy = "uxml-sim-overlay-v1";
  if (overlay.preserve_origin !== undefined) header.preserveOrigin = Boolean(overlay.preserve_origin);
  graph.solver ??= { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: 0, rng_seed: 2201, duration_s: 20, loop: true };
  if (overlay.solver && typeof overlay.solver === "object") graph.solver = { ...graph.solver, ...record(overlay.solver, "solver") };
  if (overlay.duration_s !== undefined) graph.solver.duration_s = overlay.duration_s;
  const defaults = {
    camera: { position: [6.5, 4.2, 10.5], target: [0, 0.8, 0], fov_deg: 38, projection: "perspective" },
    cutaway: { enabled: true, mode: "plane", axis: "z", offset: 0.15, invert: false, cap_fill: true, cap_color: "#f97316", cap_hatch: true },
    lighting: { preset: "daylight", sun_azimuth_deg: 45, sun_elevation_deg: 52, crease_edges: true, shadows: true },
  };
  for (const key of Object.keys(defaults)) {
    const patch = overlay[key] === undefined ? {} : record(overlay[key], key);
    graph[key] = { ...(graph[key] ?? defaults[key]), ...patch };
  }
  for (const [key, field] of sections) graph[key] = upsert(key, graph[key], overlay[field]);
  validateReferences(graph);
  return graph;
}
