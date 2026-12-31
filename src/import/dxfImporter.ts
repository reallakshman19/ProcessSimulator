import type { LengthUnit, Vec3 } from "../contracts/ir";
import { extrudeDxfFloorplanSubtree, type RawDxfEntity } from "./dxfFloorplanExtruder";
import { sha256Hex, slugId } from "./sha256";
import type { ImportDiagnostic, ImportOptions, ImportResult } from "./types";
import { DXF_INSUNITS_MAP, UNIT_TO_METERS, unitScaleFactor } from "./unitScale";

const UNSUPPORTED_TRACKED = new Set(["3DSOLID", "BODY", "REGION", "SPLINE", "HATCH", "INSERT", "ELLIPSE"]);

/**
 * Pure client-side ASCII DXF importer (LINE, LWPOLYLINE, POLYLINE/VERTEX, CIRCLE, ARC, 3DFACE).
 * Enforces fail-closed $INSUNITS check: unitless DXF refuses silent mm/m guessing.
 */
export async function importDxf(
  filename: string,
  buffer: ArrayBuffer,
  opts: ImportOptions
): Promise<ImportResult> {
  const diags: ImportDiagnostic[] = [];
  const text = new TextDecoder("utf-8").decode(buffer);
  if (text.startsWith("AutoCAD Binary DXF")) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "DXF_BINARY", message: "Binary DXF is not supported in client-side parser; re-save as ASCII DXF." }],
    };
  }

  const rawLines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < rawLines.length; i += 2) {
    const code = Number.parseInt(rawLines[i].trim(), 10);
    if (!Number.isFinite(code)) continue;
    pairs.push([code, rawLines[i + 1].trim()]);
  }

  // Pass 1: locate $INSUNITS in HEADER
  let section = "";
  let insunitsCode: number | null = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === "SECTION" && i + 1 < pairs.length && pairs[i + 1][0] === 2) {
      section = pairs[i + 1][1];
      i++;
      continue;
    }
    if (c === 0 && v === "ENDSEC") {
      section = "";
      continue;
    }
    if (section === "HEADER" && c === 9 && v === "$INSUNITS" && i + 1 < pairs.length) {
      insunitsCode = Number.parseInt(pairs[i + 1][1], 10);
    }
  }

  const headerUnit: LengthUnit | null = insunitsCode !== null ? (DXF_INSUNITS_MAP[insunitsCode] ?? null) : null;
  let sourceUnit: LengthUnit | null = headerUnit;
  let unitSource: "file_header" | "user_override" = "file_header";
  if (!sourceUnit) {
    if (opts.explicitUnitOverride) {
      sourceUnit = opts.explicitUnitOverride;
      unitSource = "user_override";
      diags.push({
        severity: "warn",
        code: "DXF_UNIT_OVERRIDE",
        message: `DXF $INSUNITS=${insunitsCode ?? "missing"}; applying explicit user unit '${sourceUnit}'.`,
      });
    } else {
      return {
        ok: false,
        needsUnitOverride: true,
        diagnostics: [{
          severity: "error",
          code: "DXF_UNIT_MISSING",
          message: `DXF $INSUNITS is ${insunitsCode ?? "missing"} (unitless/unsupported). Select an explicit source unit before importing.`,
        }],
      };
    }
  }

  const scale = unitScaleFactor(sourceUnit, opts.targetSceneUnit);
  const arcStepRad = ((opts.arcStepDeg ?? 15) * Math.PI) / 180;
  const lineVerts: number[] = [];
  const triVerts: number[] = [];
  const counts: Record<string, number> = {};
  const unsupported: Record<string, number> = {};

  const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    // DXF world coordinates are Z-up. Rotate before computing scene bounds.
    lineVerts.push(x0 * scale, z0 * scale, -y0 * scale, x1 * scale, z1 * scale, -y1 * scale);
  };
  const pushTri = (a: Vec3, b: Vec3, c: Vec3) => {
    triVerts.push(
      a[0] * scale, a[2] * scale, -a[1] * scale,
      b[0] * scale, b[2] * scale, -b[1] * scale,
      c[0] * scale, c[2] * scale, -c[1] * scale
    );
  };

  // Pass 2: collect ENTITIES
  let inEntities = false;
  let i = 0;
  let inPolyline = false;
  let polyClosed = false;
  let polyPts: Vec3[] = [];
  let polyTags: [number, string][] = [];
  const rawEntities: RawDxfEntity[] = [];

  const readEntity = (start: number): { type: string; tags: [number, string][]; next: number } => {
    const type = pairs[start][1];
    const tags: [number, string][] = [];
    let j = start + 1;
    while (j < pairs.length && pairs[j][0] !== 0) {
      tags.push(pairs[j]);
      j++;
    }
    return { type, tags, next: j };
  };

  const getNum = (tags: [number, string][], code: number, def = 0): number => {
    const hit = tags.find(([c]) => c === code);
    const n = hit ? Number.parseFloat(hit[1]) : def;
    return Number.isFinite(n) ? n : def;
  };

  while (i < pairs.length) {
    const [c, v] = pairs[i];
    if (c === 0 && v === "SECTION" && i + 1 < pairs.length && pairs[i + 1][0] === 2) {
      inEntities = pairs[i + 1][1] === "ENTITIES";
      i += 2;
      continue;
    }
    if (c === 0 && v === "ENDSEC") {
      inEntities = false;
      i++;
      continue;
    }
    if (!inEntities || c !== 0) {
      i++;
      continue;
    }

    const ent = readEntity(i);
    i = ent.next;
    if (UNSUPPORTED_TRACKED.has(ent.type)) {
      unsupported[ent.type] = (unsupported[ent.type] ?? 0) + 1;
      continue;
    }

    if (ent.type === "LINE" || ent.type === "LWPOLYLINE" || ent.type === "CIRCLE") { rawEntities.push({ type: ent.type, tags: ent.tags }); }
    else if (ent.type === "POLYLINE") { polyTags = ent.tags; }
    else if (ent.type === "SEQEND" && inPolyline && polyPts.length >= 2) { rawEntities.push({ type: "POLYLINE", tags: polyTags, vertices: polyPts.map((p) => [...p] as [number, number, number]) }); }

    if (ent.type === "LINE") {
      pushSeg(
        getNum(ent.tags, 10), getNum(ent.tags, 20), getNum(ent.tags, 30),
        getNum(ent.tags, 11), getNum(ent.tags, 21), getNum(ent.tags, 31)
      );
      counts.LINE = (counts.LINE ?? 0) + 1;
    } else if (ent.type === "LWPOLYLINE") {
      const closed = (Math.round(getNum(ent.tags, 70)) & 1) === 1;
      const elev = getNum(ent.tags, 38);
      const pts: Vec3[] = [];
      let curX: number | null = null;
      for (const [tc, tv] of ent.tags) {
        if (tc === 10) curX = Number.parseFloat(tv);
        else if (tc === 20 && curX !== null) {
          pts.push([curX, Number.parseFloat(tv), elev]);
          curX = null;
        }
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        pushSeg(pts[k][0], pts[k][1], pts[k][2], pts[k + 1][0], pts[k + 1][1], pts[k + 1][2]);
      }
      if (closed && pts.length >= 2) {
        const a = pts[pts.length - 1], b = pts[0];
        pushSeg(a[0], a[1], a[2], b[0], b[1], b[2]);
      }
      counts.LWPOLYLINE = (counts.LWPOLYLINE ?? 0) + 1;
    } else if (ent.type === "POLYLINE") {
      inPolyline = true;
      polyClosed = (Math.round(getNum(ent.tags, 70)) & 1) === 1;
      polyPts = [];
    } else if (ent.type === "VERTEX" && inPolyline) {
      polyPts.push([getNum(ent.tags, 10), getNum(ent.tags, 20), getNum(ent.tags, 30)]);
    } else if (ent.type === "SEQEND" && inPolyline) {
      for (let k = 0; k + 1 < polyPts.length; k++) {
        pushSeg(polyPts[k][0], polyPts[k][1], polyPts[k][2], polyPts[k + 1][0], polyPts[k + 1][1], polyPts[k + 1][2]);
      }
      if (polyClosed && polyPts.length >= 2) {
        const a = polyPts[polyPts.length - 1], b = polyPts[0];
        pushSeg(a[0], a[1], a[2], b[0], b[1], b[2]);
      }
      inPolyline = false;
      polyPts = [];
      counts.POLYLINE = (counts.POLYLINE ?? 0) + 1;
    } else if (ent.type === "CIRCLE") {
      const cx = getNum(ent.tags, 10), cy = getNum(ent.tags, 20), cz = getNum(ent.tags, 30);
      const r = getNum(ent.tags, 40);
      const steps = Math.max(12, Math.ceil((2 * Math.PI) / arcStepRad));
      for (let k = 0; k < steps; k++) {
        const a0 = (2 * Math.PI * k) / steps;
        const a1 = (2 * Math.PI * (k + 1)) / steps;
        pushSeg(cx + r * Math.cos(a0), cy + r * Math.sin(a0), cz, cx + r * Math.cos(a1), cy + r * Math.sin(a1), cz);
      }
      counts.CIRCLE = (counts.CIRCLE ?? 0) + 1;
    } else if (ent.type === "ARC") {
      const cx = getNum(ent.tags, 10), cy = getNum(ent.tags, 20), cz = getNum(ent.tags, 30);
      const r = getNum(ent.tags, 40);
      const aStart = (getNum(ent.tags, 50) * Math.PI) / 180;
      let aEnd = (getNum(ent.tags, 51) * Math.PI) / 180;
      if (aEnd <= aStart) aEnd += 2 * Math.PI;
      const steps = Math.max(6, Math.ceil((aEnd - aStart) / arcStepRad));
      for (let k = 0; k < steps; k++) {
        const a0 = aStart + ((aEnd - aStart) * k) / steps;
        const a1 = aStart + ((aEnd - aStart) * (k + 1)) / steps;
        pushSeg(cx + r * Math.cos(a0), cy + r * Math.sin(a0), cz, cx + r * Math.cos(a1), cy + r * Math.sin(a1), cz);
      }
      counts.ARC = (counts.ARC ?? 0) + 1;
    } else if (ent.type === "3DFACE") {
      const p0: Vec3 = [getNum(ent.tags, 10), getNum(ent.tags, 20), getNum(ent.tags, 30)];
      const p1: Vec3 = [getNum(ent.tags, 11), getNum(ent.tags, 21), getNum(ent.tags, 31)];
      const p2: Vec3 = [getNum(ent.tags, 12), getNum(ent.tags, 22), getNum(ent.tags, 32)];
      const p3: Vec3 = [getNum(ent.tags, 13, p2[0]), getNum(ent.tags, 23, p2[1]), getNum(ent.tags, 33, p2[2])];
      pushTri(p0, p1, p2);
      if (Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]) > 1e-6) {
        pushTri(p0, p2, p3);
      }
      counts["3DFACE"] = (counts["3DFACE"] ?? 0) + 1;
    }
  }

  if (opts.dxfMode === "floorplan_3d") {
    const sha = await sha256Hex(buffer), assetId = slugId("dxf3d", filename, sha);
    const ext = extrudeDxfFloorplanSubtree(assetId, filename, rawEntities, scale, opts.targetSceneUnit, opts.dxfFloorplan);
    if (ext.subtree.nodes.length <= 1) return { ok: false, diagnostics: [...diags, { severity: "error", code: "DXF_FLOORPLAN_EMPTY", message: "No extrudable 2D wall/slab/column/opening entities found in DXF." }] };
    return { ok: true, asset: { id: assetId, format: "dxf", source_filename: filename, source_sha256: sha, source_unit: sourceUnit, unit_source: unitSource, scale_to_scene: scale, schema_tag: `DXF/FLOORPLAN_3D/$INSUNITS=${insunitsCode ?? "none"}`, tessellation_status: "EXTRUDED_FLOORPLAN_NODES", provenance: "EXTERNAL_REFERENCE", summary: { mode: "floorplan_3d", entity_counts: ext.subtree.entityCounts, node_count: ext.subtree.nodes.length, bbox_min: ext.bboxMin, bbox_max: ext.bboxMax } }, subtree: ext.subtree, diagnostics: [...diags, ...ext.diagnostics] };
  }

  if (lineVerts.length === 0 && triVerts.length === 0) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "DXF_EMPTY", message: "No supported geometry entities found in DXF." }],
    };
  }

  // Compute exact bounding box in scene units
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const scan = (arr: number[]) => {
    for (let k = 0; k < arr.length; k += 3) {
      const x = arr[k], y = arr[k + 1], z = arr[k + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  };
  scan(lineVerts);
  scan(triVerts);

  const sha = await sha256Hex(buffer);
  const assetId = slugId("dxf", filename, sha);
  const segCount = Math.floor(lineVerts.length / 6);
  const triCount = Math.floor(triVerts.length / 9);

  if (Object.keys(unsupported).length > 0) {
    diags.push({
      severity: "warn",
      code: "DXF_UNSUPPORTED_ENTITIES",
      message: `Skipped unsupported entities: ${Object.entries(unsupported).map(([k, v]) => `${k}=${v}`).join(", ")}.`,
    });
  }
  diags.push({
    severity: "info",
    code: "DXF_OK",
    message: `Imported ${segCount} line segment(s) and ${triCount} face triangle(s) from '${sourceUnit}' (${unitSource}), scaled x${scale} -> '${opts.targetSceneUnit}'.`,
  });

  return {
    ok: true,
    asset: {
      id: assetId,
      format: "dxf",
      source_filename: filename,
      source_sha256: sha,
      source_unit: sourceUnit,
      unit_source: unitSource,
      scale_to_scene: scale,
      schema_tag: `DXF/$INSUNITS=${insunitsCode ?? "none"}`,
      tessellation_status: "WIREFRAME_AND_FACES",
      provenance: "EXTERNAL_REFERENCE",
      summary: {
        entity_counts: counts,
        unsupported_entities: unsupported,
        line_segments: segCount,
        triangles: triCount,
        bbox_min: [minX, minY, minZ],
        bbox_max: [maxX, maxY, maxZ],
      },
    },
    geometry: {
      assetId,
      format: "dxf",
      positions: new Float32Array(triVerts),
      indices: null,
      lines: new Float32Array(lineVerts),
      points: new Float32Array(0),
      bboxMin: [minX, minY, minZ],
      bboxMax: [maxX, maxY, maxZ],
      sourceUnit,
      scaleToMeters: UNIT_TO_METERS[sourceUnit],
    },
    diagnostics: diags,
  };
}
