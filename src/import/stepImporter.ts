import type { LengthUnit, Vec3 } from "../contracts/ir";
import { getOcctSource, tryTessellateStepWithOcct } from "./occtAdapter";
import { sha256Hex, slugId } from "./sha256";
import type { ImportDiagnostic, ImportOptions, ImportResult } from "./types";
import { UNIT_TO_METERS, unitScaleFactor } from "./unitScale";

const MAX_POINTS = 50_000;

/**
 * Pure client-side ISO 10303-21 STEP (.stp / .step) importer with optional local OCCT WASM solid tessellation.
 *
 * Honesty & fail-closed boundary:
 * - If a local `occt-import-js` WASM kernel is present (`./occt/` or user-supplied) and `useLocalOcct !== false`,
 *   real B-rep solid triangles + normals are generated (`tessellation_status = "OCCT_BREP_TRIANGLES"`).
 * - Otherwise, extracts exact Part-21 schema, units, entity counts, and `CARTESIAN_POINT` cloud only
 *   (`tessellation_status = "POINT_CLOUD_METADATA_ONLY_NEEDS_OCCT"`). Never fabricates solid faces.
 */
export async function importStep(
  filename: string,
  buffer: ArrayBuffer,
  opts: ImportOptions
): Promise<ImportResult> {
  const diags: ImportDiagnostic[] = [];
  const text = new TextDecoder("utf-8").decode(buffer);

  if (!text.includes("ISO-10303-21;") || !text.includes("END-ISO-10303-21;")) {
    return {
      ok: false,
      diagnostics: [{
        severity: "error",
        code: "STEP_BAD_HEADER",
        message: "Missing ISO-10303-21; / END-ISO-10303-21; envelope. Not a valid STEP Part 21 file.",
      }],
    };
  }

  const schemaMatch = text.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
  const schemaRaw = schemaMatch ? schemaMatch[1] : "UNKNOWN";
  const schemaClass = schemaRaw.includes("AP242")
    ? "AP242"
    : schemaRaw.includes("CONFIG_CONTROL_DESIGN") || schemaRaw.includes("AP203")
      ? "AP203"
      : schemaRaw.includes("AUTOMOTIVE_DESIGN") || schemaRaw.includes("AP214")
        ? "AP214"
        : schemaRaw.slice(0, 32);

  let detectedUnit: LengthUnit | null = null;
  if (/SI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\.\s*\)/i.test(text)) detectedUnit = "mm";
  else if (/SI_UNIT\s*\(\s*\.CENTI\.\s*,\s*\.METRE\.\s*\)/i.test(text)) detectedUnit = "cm";
  else if (/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\.\s*\)/i.test(text)) detectedUnit = "m";
  else if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(text)) detectedUnit = "in";
  else if (/CONVERSION_BASED_UNIT\s*\(\s*'FOOT'/i.test(text)) detectedUnit = "ft";

  let sourceUnit: LengthUnit | null = detectedUnit;
  let unitSource: "file_header" | "user_override" = "file_header";
  if (!sourceUnit) {
    if (opts.explicitUnitOverride) {
      sourceUnit = opts.explicitUnitOverride;
      unitSource = "user_override";
      diags.push({
        severity: "warn",
        code: "STEP_UNIT_OVERRIDE",
        message: `No unambiguous length unit detected in STEP entities; applying explicit user unit '${sourceUnit}'.`,
      });
    } else {
      return {
        ok: false,
        needsUnitOverride: true,
        diagnostics: [{
          severity: "error",
          code: "STEP_UNIT_UNRESOLVED",
          message: "Could not resolve STEP length unit unambiguously. Choose an explicit unit override to continue.",
        }],
      };
    }
  }

  const scale = unitScaleFactor(sourceUnit, opts.targetSceneUnit);
  const countEntity = (name: string): number => {
    const re = new RegExp(`=\\s*${name}\\s*\\(`, "gi");
    return (text.match(re) ?? []).length;
  };
  const entityCounts = {
    MANIFOLD_SOLID_BREP: countEntity("MANIFOLD_SOLID_BREP"),
    CLOSED_SHELL: countEntity("CLOSED_SHELL"),
    ADVANCED_FACE: countEntity("ADVANCED_FACE"),
    CYLINDRICAL_SURFACE: countEntity("CYLINDRICAL_SURFACE"),
    TOROIDAL_SURFACE: countEntity("TOROIDAL_SURFACE"),
    PLANE: countEntity("PLANE"),
    B_SPLINE_SURFACE: countEntity("B_SPLINE_SURFACE(?:_WITH_KNOTS)?"),
    EDGE_CURVE: countEntity("EDGE_CURVE"),
    VERTEX_POINT: countEntity("VERTEX_POINT"),
    CARTESIAN_POINT: countEntity("CARTESIAN_POINT"),
  };

  const sha = await sha256Hex(buffer);
  const assetId = slugId("step", filename, sha);

  // Attempt local OCCT WASM solid tessellation when enabled & locally hosted
  if (opts.useLocalOcct !== false) {
    const occtRes = await tryTessellateStepWithOcct(buffer, opts.targetSceneUnit, opts.occtParams);
    if (occtRes) {
      diags.push({
        severity: "info",
        code: "STEP_OCCT_BREP_OK",
        message: `Local OCCT (${getOcctSource()}) tessellated ${occtRes.meshCount} mesh(es), ${occtRes.faceCount} B-rep face(s), ${occtRes.vertexCount} vertices, ${occtRes.triangleCount} triangles in '${opts.targetSceneUnit}'.`,
      });
      return {
        ok: true,
        asset: {
          id: assetId,
          format: "step",
          source_filename: filename,
          source_sha256: sha,
          source_unit: sourceUnit,
          unit_source: unitSource,
          scale_to_scene: scale,
          schema_tag: `STEP/${schemaClass}`,
          tessellation_status: "OCCT_BREP_TRIANGLES",
          provenance: "EXTERNAL_REFERENCE",
          summary: {
            schema_raw: schemaRaw,
            entity_counts: entityCounts,
            occt_source: getOcctSource(),
            meshes: occtRes.meshCount,
            brep_faces: occtRes.faceCount,
            vertices: occtRes.vertexCount,
            triangles: occtRes.triangleCount,
            bbox_min: occtRes.bboxMin,
            bbox_max: occtRes.bboxMax,
          },
        },
        geometry: {
          assetId,
          format: "step",
          positions: occtRes.positions,
          normals: occtRes.normals,
          indices: occtRes.indices,
          lines: new Float32Array(0),
          points: new Float32Array(0),
          bboxMin: occtRes.bboxMin,
          bboxMax: occtRes.bboxMax,
          sourceUnit,
          scaleToMeters: UNIT_TO_METERS[sourceUnit],
        },
        diagnostics: diags,
      };
    }
  }

  // Honest fallback: Part-21 CARTESIAN_POINT cloud + metadata only
  const ptRe = /CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*\)\s*\)/gi;
  const pts: number[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let m: RegExpExecArray | null;
  let truncated = false;
  while ((m = ptRe.exec(text)) !== null) {
    if (pts.length / 3 >= MAX_POINTS) {
      truncated = true;
      break;
    }
    const x = Number.parseFloat(m[1]) * scale;
    const y = Number.parseFloat(m[2]) * scale;
    const z = Number.parseFloat(m[3]) * scale;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    pts.push(x, y, z);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  if (pts.length === 0) {
    return {
      ok: false,
      diagnostics: [{
        severity: "error",
        code: "STEP_NO_POINTS",
        message: "No CARTESIAN_POINT entities extracted from STEP DATA section and no local OCCT runtime available.",
      }],
    };
  }

  const pointCount = pts.length / 3;
  diags.push({
    severity: "warn",
    code: "STEP_NO_LOCAL_BREP_KERNEL",
    message: "Local OCCT WASM runtime not found at ./occt/occt-import-js.wasm (run `npm run setup:occt` or load local occt-import-js.js + .wasm in Import panel). Loaded exact CARTESIAN_POINT cloud + metadata only; no fake solid faces generated.",
  });
  if (truncated) {
    diags.push({
      severity: "warn",
      code: "STEP_POINTS_TRUNCATED",
      message: `Point cloud capped at ${MAX_POINTS} CARTESIAN_POINT entries.`,
    });
  }
  diags.push({
    severity: "info",
    code: "STEP_OK",
    message: `Parsed STEP ${schemaClass}, unit='${sourceUnit}' (${unitSource}), ${pointCount} point(s), solids=${entityCounts.MANIFOLD_SOLID_BREP}, faces=${entityCounts.ADVANCED_FACE}.`,
  });

  const bboxMin: Vec3 = [minX, minY, minZ];
  const bboxMax: Vec3 = [maxX, maxY, maxZ];

  return {
    ok: true,
    asset: {
      id: assetId,
      format: "step",
      source_filename: filename,
      source_sha256: sha,
      source_unit: sourceUnit,
      unit_source: unitSource,
      scale_to_scene: scale,
      schema_tag: `STEP/${schemaClass}`,
      tessellation_status: "POINT_CLOUD_METADATA_ONLY_NEEDS_OCCT",
      provenance: "EXTERNAL_REFERENCE",
      summary: {
        schema_raw: schemaRaw,
        entity_counts: entityCounts,
        points_loaded: pointCount,
        points_truncated: truncated,
        bbox_min: bboxMin,
        bbox_max: bboxMax,
      },
    },
    geometry: {
      assetId,
      format: "step",
      positions: new Float32Array(0),
      indices: null,
      lines: new Float32Array(0),
      points: new Float32Array(pts),
      bboxMin,
      bboxMax,
      sourceUnit,
      scaleToMeters: UNIT_TO_METERS[sourceUnit],
    },
    diagnostics: diags,
  };
}
