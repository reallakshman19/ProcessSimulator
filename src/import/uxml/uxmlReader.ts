import type { ImportDiagnostic } from "../types";
import type { UxmlAdapterGraph, UxmlAnchor, UxmlComponent, UxmlPipeline, UxmlPort, UxmlSupport } from "./types";

import { readUxmlDocument } from "./uxmlDocument.mjs";
export { detectUxmlUpAxis, normalizeLengthUnit } from "./uxmlDocument.mjs";

const VERIFIED_PSI116_NS = new Set(["http://aveva.com/pipeStress116.xsd", "http://aveva.com/pipestress116.xsd"]);
const unescapeXml = (v: string) =>
  String(v ?? "").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][A-Za-z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) attrs[m[1]] = unescapeXml(m[2] ?? m[3] ?? "");
  return attrs;
}

export type ParsedUxmlResult =
  | { ok: true; profile: "UXML" | "UXML-STUDIO-FULL" | "PSI116"; graph: UxmlAdapterGraph; diagnostics: ImportDiagnostic[] }
  | { ok: false; diagnostics: ImportDiagnostic[] };

function readPsi116ReadOnly(text: string, diags: ImportDiagnostic[]): ParsedUxmlResult {
  const rootMatch = text.match(/<((?:[A-Za-z_][\w.-]*:)?PipeStressExport)\b([^>]*)>/);
  if (!rootMatch) return { ok: false, diagnostics: [{ severity: "error", code: "PSI116_NO_ROOT", message: "Missing PipeStressExport root." }] };
  const rootAttrs = parseAttributes(rootMatch[2]);
  const prefix = rootMatch[1].includes(":") ? rootMatch[1].split(":")[0] : "";
  const ns = rootAttrs[prefix ? `xmlns:${prefix}` : "xmlns"] ?? "";
  if (!VERIFIED_PSI116_NS.has(ns)) return { ok: false, diagnostics: [{ severity: "error", code: "PSI116_UNVERIFIED_NAMESPACE", message: `Unverified namespace '${ns}'.` }] };
  const unitTag = (text.match(/<LengthUnit[^>]*>([^<]+)</i)?.[1] ?? "MM").trim();
  const pipelines: UxmlPipeline[] = [], components: UxmlComponent[] = [], anchors: UxmlAnchor[] = [], ports: UxmlPort[] = [], supports: UxmlSupport[] = [];
  const branchRe = /<Branch\b[^>]*>([\s\S]*?)<\/Branch>/gi;
  let bm: RegExpExecArray | null, bi = 0;
  while ((bm = branchRe.exec(text)) !== null) {
    const bBody = bm[1], bName = (bBody.match(/<Branchname[^>]*>([^<]+)</i)?.[1] ?? `Branch_${bi + 1}`).trim();
    pipelines.push({ id: `PSI_LINE_${bi + 1}`, pipelineRef: bName, lineNo: bName });
    const ptRe = /<Point\b[^>]*>([\s\S]*?)<\/Point>/gi;
    const pts: { x: number; y: number; z: number }[] = [];
    let pm: RegExpExecArray | null;
    while ((pm = ptRe.exec(bBody)) !== null) {
      const x = Number(pm[1].match(/<X[^>]*>([^<]+)</i)?.[1] ?? 0);
      const y = Number(pm[1].match(/<Y[^>]*>([^<]+)</i)?.[1] ?? 0);
      const z = Number(pm[1].match(/<Z[^>]*>([^<]+)</i)?.[1] ?? 0);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) pts.push({ x, y, z });
    }
    for (let k = 0; k < pts.length - 1; k++) {
      const cid = `PSI_${bi + 1}_P${k + 1}`;
      const a1 = `${cid}_EP1`, a2 = `${cid}_EP2`;
      anchors.push({ id: a1, componentId: cid, role: "EP1", point: pts[k] }, { id: a2, componentId: cid, role: "EP2", point: pts[k + 1] });
      components.push({ id: cid, type: "PIPE", normalizedType: "PIPE", pipelineRef: bName, name: `${bName} Seg ${k + 1}`, bore: 150, anchorIds: [a1, a2] });
    }
    bi++;
  }
  const graph: UxmlAdapterGraph = {
    schemaVersion: "psi116", profile: "PSI116", header: { source: "psi116" }, sources: [], mappings: [],
    units: { coordinates: unitTag, bore: unitTag, length: unitTag, upAxis: "Z_UP" },
    pipelines, components, anchors, ports, segments: [], supports, topologyHints: [], rayEvidence: [], lossContract: [], diagnostics: [], adapter: {},
  };
  return { ok: true, profile: "PSI116", graph, diagnostics: diags };
}

export function parseUxmlXml(xmlText: string): ParsedUxmlResult {
  const diags: ImportDiagnostic[] = [];
  const trimmed = xmlText.trim();
  if (!trimmed) return { ok: false, diagnostics: [{ severity: "error", code: "UXML_EMPTY", message: "Empty XML input." }] };
  // Only dispatch PSI116 when its actual root matches. Never dispatch from
  // a comment, attribute or CDATA containing a second document.
  const psi = trimmed.replace(/^<\?xml\s[^?]*\?>\s*/, "").replace(/<!--[\s\S]*?-->/g, "");
  if (/^<(?:[A-Za-z_][\w.-]*:)?PipeStressExport\b/.test(psi.trimStart())) {
    return readPsi116ReadOnly(psi, diags);
  }

  try {
    const graph = readUxmlDocument(xmlText);
    const studio = graph.profile === "UXML-STUDIO-FULL" || graph.schemaVersion === "uxml-scene-v2" ||
      Boolean(graph.solver || graph.sceneNodes?.length || graph.simCompartments?.length || graph.params?.length);
    return { ok: true, profile: studio ? "UXML-STUDIO-FULL" : "UXML", graph, diagnostics: diags };
  } catch (error) {
    return { ok: false, diagnostics: [{ severity: "error", code: "UXML_INVALID_DOCUMENT", message: String(error) }] };
  }
}
