#!/usr/bin/env node
/**
 * CutawayMotionStudio v0.22 — Standalone Zero-Dependency AI-to-UXML Terminal CLI.
 *
 * Commands:
 *   node scripts/ai_to_uxml.mjs --digest <source.uxml> [--out digest.json]
 *     Extracts a compact ~2 KB Topology Digest from a large CEG UXML file for any AI chat/agent.
 *
 *   node scripts/ai_to_uxml.mjs --merge <source.uxml> <overlay.json> --out <enriched_live.uxml>
 *     Merges an AI-generated `uxml-sim-overlay-v1` JSON non-destructively onto the CAD UXML,
 *     preserving 100% of coordinates/catalogue records and emitting `UXML-STUDIO-FULL` (.uxml).
 *
 *   node scripts/ai_to_uxml.mjs --validate <file.uxml>
 *     Validates UXML root, JSON-encoded sections, component count, and studio simulation sections.
 */
import fs from "node:fs";
import path from "node:path";

import { normalizeLengthUnit, readUxmlDocument, toUxmlXml } from "../src/import/uxml/uxmlDocument.mjs";
import { mergeOverlay } from "../src/import/uxml/mergeOverlay.mjs";

function readText(file) {
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(path.resolve(file)));
}

function readDocument(file) {
  const graph = readUxmlDocument(readText(file));
  const { length, coordinates } = graph.units;
  const unit = normalizeLengthUnit(graph.sceneNodes?.length ? length ?? coordinates : coordinates ?? length);
  if (!unit || (graph.sceneNodes?.length && !["m", "mm", "ft"].includes(unit))) {
    throw Error("Missing or unsupported UXML length unit.");
  }
  return graph;
}

function buildDigest({ units, components: comps }) {
  const lines = new Map();
  const interactive = [];
  for (const c of comps) {
    const ref = c.pipelineRef || "UNASSIGNED";
    const raw = c.rawAttributes ?? {};
    const typ = String(c.normalizedType || c.type || "UNKNOWN").toUpperCase();
    if (!lines.has(ref)) {
      lines.set(ref, {
        pipelineRef: ref, fluid: raw.FLUID, temperatureC: raw["TEMPERATURE-1"], pressureKPa: raw["PRESSURE-1"],
        insulationThicknessMm: raw["INSULATION-THICKNESS"], componentCount: 0, valveIds: [], teeIds: [], oletIds: [],
      });
    }
    const ln = lines.get(ref);
    ln.componentCount++;
    if (typ.includes("VALVE")) ln.valveIds.push(c.id);
    if (typ === "TEE") ln.teeIds.push(c.id);
    if (typ === "OLET") ln.oletIds.push(c.id);
    if (typ.includes("VALVE") || typ === "TEE" || typ === "OLET" || typ === "SUPPORT") {
      interactive.push({ id: c.id, type: typ, subtype: raw.SUBTYPE, pipelineRef: ref, size: c.sizeRaw });
    }
  }
  return { schema_version: "uxml-topology-digest-v1", units, totalComponents: comps.length, pipelines: Array.from(lines.values()), interactiveComponents: interactive.slice(0, 48) };
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "--help") {
    console.log("Usage:\n  node scripts/ai_to_uxml.mjs --digest <src.uxml> [--out digest.json]\n  node scripts/ai_to_uxml.mjs --merge <src.uxml> <overlay.json> --out <out.uxml>\n  node scripts/ai_to_uxml.mjs --validate <file.uxml>");
    process.exit(0);
  }
  if (cmd === "--digest") {
    const src = readDocument(args[1]);
    const dig = JSON.stringify(buildDigest(src), null, 2) + "\n";
    const outIdx = args.indexOf("--out");
    if (outIdx > 0 && args[outIdx + 1]) {
      fs.writeFileSync(path.resolve(args[outIdx + 1]), dig, "utf-8");
      console.log(`Wrote digest to ${args[outIdx + 1]}`);
    } else process.stdout.write(dig);
    return;
  }
  if (cmd === "--merge") {
    const src = readDocument(args[1]);
    const ov = JSON.parse(readText(args[2]));
    const outXml = toUxmlXml(mergeOverlay(src, ov));
    const outIdx = args.indexOf("--out");
    const outPath = outIdx > 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : path.resolve("enriched_studio.uxml");
    fs.writeFileSync(outPath, outXml, "utf-8");
    console.log(`Merged UXML-STUDIO-FULL -> ${outPath} (${(outXml.length / 1024).toFixed(1)} KB)`);
    return;
  }
  if (cmd === "--validate") {
    const { schemaVersion, profile, components, params = [], simCompartments = [] } = readDocument(args[1]);
    console.log("[PASS] Valid UXML: schema=" + schemaVersion + ", profile=" + profile +
      ", components=" + components.length + ", params=" + params.length + ", simCompartments=" + simCompartments.length);
    return;
  }
  console.error(`Unknown option: ${cmd}`);
  process.exit(1);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
