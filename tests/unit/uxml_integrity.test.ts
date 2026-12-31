import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import pid from "../../examples/demo_process_network_pid.scene.json";
import type { SceneIr } from "../../src/contracts/ir";
import { importUxml, parseUxmlXml, sceneIrToUxml } from "../../src/import";
import { mergeUxmlSimOverlay } from "../../src/import/uxml/uxmlDigest";

const tmp = mkdtempSync(join(tmpdir(), "cms-uxml-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const sample = readFileSync("examples/sample_assets/wt01_multi_entity_sample.uxml", "utf8");
const cli = (...args: string[]) => spawnSync(process.execPath, ["scripts/ai_to_uxml.mjs", ...args], { encoding: "utf8" });
const file = (name: string, data: string) => {
  const path = join(tmp, name);
  writeFileSync(path, data);
  return path;
};
const graph = (xml: string) => {
  const parsed = parseUxmlXml(xml);
  if (!parsed.ok) throw Error(JSON.stringify(parsed.diagnostics));
  return parsed.graph;
};
const base = sceneIrToUxml(pid as SceneIr, { preservedTopology: graph(sample) });
const overlay = {
  schema_version: "uxml-sim-overlay-v1",
  params: [{ ...pid.params[0], label: "Updated name" }, { ...pid.params[0], id: "extra" }],
  component_bindings: [{ targetKind: "componentId", targetId: "VALV-01", bindings: { flow_param: "extra" } }],
  camera: { fov_deg: 42 },
};

describe("UXML document boundaries", () => {
  it.each([
    "<UXML schemaVersion='unsupported'><Components/></UXML>",
    "<UXML><Components>", sample.replace("</UXML>", ""), "<![CDATA[<UXML></UXML>]]>",
    "<UXML></UXML><UXML></UXML>", "<UXML><Rules></Params></UXML>",
    "<UXML><Units/><Units/></UXML>", "<UXML><Rules><Item data='null'/></Rules></UXML>",
    "<UXML><Camera data='{'/></UXML>", "<UXML><Params><Item/></Params></UXML>",
    "<UXML><Units coordinates='m' coordinates='mm'/></UXML>",
    "<UXML><Header title='&custom;'/></UXML>", "<!DOCTYPE UXML><UXML/>",
    "<UXML><Rules><Item data='{}'/><Rules/></Rules></UXML>",
  ])("rejects malformed or ambiguous documents in Studio and CLI #%#", xml => {
    expect(parseUxmlXml(xml).ok).toBe(false);
    expect(cli("--validate", file("bad.uxml", xml)).status).toBe(1);
  });
  it("accepts a BOM and numeric references and ignores markup in comments", () => {
    const xml = "\ufeff" + sample.replace("<Header ", "<!-- <Params/><PipeStressExport/> --><Header ")
      .replace("WT01-SAMPLE", "WT01&#x2D;SAMPLE &amp; Co");
    expect(graph(xml).header.modelId).toBe("WT01-SAMPLE & Co");
    expect(cli("--validate", file("valid.uxml", xml)).status).toBe(0);
  });
  it("requires a usable length unit in the CLI, which has no unit override", () => {
    const missing = sample.replace(/<Units[^>]*>/, "");
    expect(cli("--validate", file("unitless.uxml", missing)).status).toBe(1);
  });
  it("rejects invalid UTF-8 rather than substituting a replacement character", async () => {
    const data = new TextEncoder().encode(sample);
    data[sample.indexOf("WT01-SAMPLE")] = 255;
    expect((await importUxml("bad.uxml", data.buffer, { targetSceneUnit: "m" })).ok).toBe(false);
    const path = join(tmp, "bad-encoding.uxml");
    writeFileSync(path, data);
    expect(cli("--digest", path).status).toBe(1);
  });
});

describe("Non-destructive overlay edits", () => {
  it("retains unrelated records, solver settings, and CAD across repeat and cross-tool merges", () => {
    const original = graph(base);
    const merged = mergeUxmlSimOverlay(original, overlay);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(original).toEqual(graph(base));
    expect(merged.graph.params).toHaveLength(pid.params.length + 1);
    expect(merged.graph.params?.[0].label).toBe("Updated name");
    expect(merged.graph.camera).toEqual({ ...original.camera, fov_deg: 42 });
    for (const k of ["rules","simLinks","simCompartments","scenarios","solver","cutaway","components","anchors","sceneNodes"] as const)
      expect(merged.graph[k]).toEqual(original[k]);
    const again = mergeUxmlSimOverlay(merged.xml, overlay);
    expect(again.ok && again.xml).toBe(merged.xml);
    const input = file("base.uxml", base), ov = file("overlay.json", "\ufeff" + JSON.stringify(overlay));
    const output = join(tmp, "out.uxml");
    for (const src of [input, output]) {
      const r = cli("--merge", src, ov, "--out", output);
      expect(r.status, r.stderr).toBe(0);
      expect(readFileSync(output, "utf8")).toBe(merged.xml);
    }
  });
  it("preserves inferred topology and produces identical Studio and CLI enrichment", () => {
    const result = mergeUxmlSimOverlay(sample, overlay);
    if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
    const out = join(tmp, "topology-out.uxml");
    const r = cli("--merge", file("sample.uxml", sample), file("edit.json", JSON.stringify(overlay)), "--out", out);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(result.xml);
    expect(graph(result.xml).components).toEqual(graph(sample).components);
  });
  it("merges binding fields by target and does not clear collections on empty arrays", () => {
    const a = mergeUxmlSimOverlay(base, overlay);
    if (!a.ok) throw Error("initial merge failed");
    const b = mergeUxmlSimOverlay(a.xml, { ...overlay, rules: [], component_bindings: [
      { ...overlay.component_bindings[0], bindings: { link_id: pid.sim_network.links[0].id } },
    ] });
    expect(b.ok && b.graph.componentBindings).toEqual([{
      ...overlay.component_bindings[0], bindings: { flow_param: "extra", link_id: pid.sim_network.links[0].id },
    }]);
    expect(b.ok && b.graph.rules).toEqual(pid.rules);
  });
  it.each([
    { component_bindings: [{ ...overlay.component_bindings[0], targetId: "missing" }] },
    { component_bindings: [{ ...overlay.component_bindings[0], bindings: { link_id: "missing" } }] },
    { component_bindings: [{ ...overlay.component_bindings[0], bindings: { compartment_id: "missing" } }] },
    { component_bindings: [{ ...overlay.component_bindings[0], bindings: { rotate_param: "missing" } }] },
    { sim_links: [{ ...pid.sim_network.links[0], from_compartment: "missing" }] },
    { params: [JSON.parse('{"id":"p","__proto__":{}}')] },
    { rules: [{ id: "bad", kind: "expr", expression: "1", output_param: "missing" }] },
    { params: [pid.params[0], pid.params[0]] }, { rules: [null] }, { rules: {} },
    { scenarios: [{ id: "new", param_overrides: { missing: 3 } }] },
  ])("rejects invalid edits without overwriting the output #%#", patch => {
    const bad = { ...overlay, ...patch };
    expect(mergeUxmlSimOverlay(base, bad).ok).toBe(false);
    const out = file("keep.uxml", "keep");
    expect(cli("--merge", file("src.uxml", base), file("bad.json", JSON.stringify(bad)), "--out", out).status).toBe(1);
    expect(readFileSync(out, "utf8")).toBe("keep");
  });
});
