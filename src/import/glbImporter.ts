import type { Vec3 } from "../contracts/ir";
import { sha256Hex, slugId } from "./sha256";
import type { ImportDiagnostic, ImportOptions, ImportResult } from "./types";
import { unitScaleFactor } from "./unitScale";

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfJson {
  asset?: { version?: string; generator?: string };
  extensionsRequired?: string[];
  buffers?: { uri?: string; byteLength: number }[];
  bufferViews?: GltfBufferView[];
  accessors?: GltfAccessor[];
  meshes?: {
    name?: string;
    primitives?: {
      attributes?: { POSITION?: number };
      indices?: number;
      mode?: number;
    }[];
  }[];
}

/**
 * Pure client-side GLB (glTF 2.0 binary) importer.
 * Enforces strict header/chunk bounds, fails closed on Draco/external URIs,
 * preserves glTF spec meter units, and produces exact Float32/Uint32 slabs.
 */
export async function importGlb(
  filename: string,
  buffer: ArrayBuffer,
  opts: ImportOptions
): Promise<ImportResult> {
  const diags: ImportDiagnostic[] = [];
  if (buffer.byteLength < 20) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_TOO_SHORT", message: "File shorter than 20-byte GLB header." }],
    };
  }
  const dv = new DataView(buffer);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  const declaredLen = dv.getUint32(8, true);
  if (magic !== GLB_MAGIC) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_BAD_MAGIC", message: "Invalid GLB magic header (expected glTF)." }],
    };
  }
  if (version !== 2) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_VERSION", message: `Unsupported GLB version ${version} (expected 2).` }],
    };
  }
  if (declaredLen !== buffer.byteLength) {
    diags.push({
      severity: "warn",
      code: "GLB_LEN_MISMATCH",
      message: `Header declares ${declaredLen} bytes; buffer has ${buffer.byteLength} bytes.`,
    });
  }

  let offset = 12;
  let jsonBytes: Uint8Array | null = null;
  let binOffset = -1;
  let binLength = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (offset + chunkLen > buffer.byteLength) {
      return {
        ok: false,
        diagnostics: [{ severity: "error", code: "GLB_TRUNCATED_CHUNK", message: "Chunk extends beyond file end." }],
      };
    }
    if (chunkType === CHUNK_JSON) {
      jsonBytes = new Uint8Array(buffer, offset, chunkLen);
    } else if (chunkType === CHUNK_BIN) {
      binOffset = offset;
      binLength = chunkLen;
    }
    offset += chunkLen;
  }

  if (!jsonBytes) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_NO_JSON", message: "Missing GLB JSON chunk." }],
    };
  }

  let gltf: GltfJson;
  try {
    gltf = JSON.parse(new TextDecoder("utf-8").decode(jsonBytes));
  } catch (e) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_BAD_JSON", message: `JSON chunk parse error: ${String(e)}` }],
    };
  }

  const reqExt = gltf.extensionsRequired ?? [];
  const blocking = reqExt.filter((x) => x.includes("draco") || x.includes("meshopt") || x.includes("quantization"));
  if (blocking.length > 0) {
    return {
      ok: false,
      diagnostics: [{
        severity: "error",
        code: "GLB_COMPRESSED_EXT",
        message: `Required compressed extension(s) unsupported in offline decoder: ${blocking.join(", ")}. Export uncompressed glTF 2.0 binary.`,
      }],
    };
  }

  const hasExternal = (gltf.buffers ?? []).some((b) => typeof b.uri === "string" && !b.uri.startsWith("data:"));
  if (hasExternal) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_EXTERNAL_URI", message: "External buffer URIs cannot be resolved in single-file offline import." }],
    };
  }
  if (binOffset < 0) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_NO_BIN", message: "Missing embedded BIN chunk for mesh vertices." }],
    };
  }

  const scale = unitScaleFactor("m", opts.targetSceneUnit);
  const views = gltf.bufferViews ?? [];
  const accessors = gltf.accessors ?? [];
  const meshes = gltf.meshes ?? [];

  const posOut: number[] = [];
  const idxOut: number[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let primCount = 0;

  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      if (mode !== 4) {
        diags.push({ severity: "warn", code: "GLB_NON_TRI_MODE", message: `Skipped primitive mode ${mode} (only TRIANGLES=4 imported).` });
        continue;
      }
      const posAccIdx = prim.attributes?.POSITION;
      if (posAccIdx === undefined) continue;
      const posAcc = accessors[posAccIdx];
      if (!posAcc || posAcc.componentType !== 5126 || posAcc.type !== "VEC3" || posAcc.bufferView === undefined) {
        diags.push({ severity: "warn", code: "GLB_POS_UNSUPPORTED", message: "Skipped non-float32 VEC3 POSITION accessor." });
        continue;
      }
      const pv = views[posAcc.bufferView];
      if (!pv) continue;
      const baseOff = binOffset + (pv.byteOffset ?? 0) + (posAcc.byteOffset ?? 0);
      const stride = pv.byteStride && pv.byteStride >= 12 ? pv.byteStride : 12;
      if (baseOff + (posAcc.count - 1) * stride + 12 > binOffset + binLength) {
        return {
          ok: false,
          diagnostics: [{ severity: "error", code: "GLB_OOB_POSITION", message: "POSITION accessor exceeds BIN chunk length." }],
        };
      }
      const vBase = posOut.length / 3;
      for (let i = 0; i < posAcc.count; i++) {
        const p = baseOff + i * stride;
        const x = dv.getFloat32(p, true) * scale;
        const y = dv.getFloat32(p + 4, true) * scale;
        const z = dv.getFloat32(p + 8, true) * scale;
        posOut.push(x, y, z);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }

      if (prim.indices !== undefined) {
        const ia = accessors[prim.indices];
        const iv = ia?.bufferView !== undefined ? views[ia.bufferView] : undefined;
        if (!ia || !iv) continue;
        const ib = binOffset + (iv.byteOffset ?? 0) + (ia.byteOffset ?? 0);
        const step = ia.componentType === 5121 ? 1 : ia.componentType === 5123 ? 2 : ia.componentType === 5125 ? 4 : 0;
        if (step === 0 || ib + ia.count * step > binOffset + binLength) {
          return {
            ok: false,
            diagnostics: [{ severity: "error", code: "GLB_OOB_INDEX", message: "Index accessor out of bounds or unsupported type." }],
          };
        }
        for (let i = 0; i < ia.count; i++) {
          const val =
            step === 1
              ? dv.getUint8(ib + i)
              : step === 2
                ? dv.getUint16(ib + i * 2, true)
                : dv.getUint32(ib + i * 4, true);
          idxOut.push(vBase + val);
        }
      } else {
        for (let i = 0; i < posAcc.count; i++) idxOut.push(vBase + i);
      }
      primCount++;
    }
  }

  if (posOut.length === 0 || idxOut.length < 3) {
    return {
      ok: false,
      diagnostics: [{ severity: "error", code: "GLB_EMPTY_MESH", message: "No importable triangle primitives found in GLB." }],
    };
  }

  const sha = await sha256Hex(buffer);
  const assetId = slugId("glb", filename, sha);
  const bboxMin: Vec3 = [minX, minY, minZ];
  const bboxMax: Vec3 = [maxX, maxY, maxZ];
  const triCount = Math.floor(idxOut.length / 3);
  const vertCount = posOut.length / 3;

  diags.push({
    severity: "info",
    code: "GLB_OK",
    message: `Imported ${vertCount} vertices, ${triCount} triangles across ${primCount} primitive(s). glTF 2.0 spec unit: meters.`,
  });

  return {
    ok: true,
    asset: {
      id: assetId,
      format: "glb",
      source_filename: filename,
      source_sha256: sha,
      source_unit: "m",
      unit_source: "gltf_spec_meters",
      scale_to_scene: scale,
      schema_tag: `glTF/${gltf.asset?.version ?? "2.0"}`,
      tessellation_status: "EXACT_TRIANGLES",
      provenance: "EXTERNAL_REFERENCE",
      summary: {
        vertices: vertCount,
        triangles: triCount,
        primitives: primCount,
        meshes: meshes.length,
        generator: gltf.asset?.generator ?? "unknown",
        bbox_min: bboxMin,
        bbox_max: bboxMax,
      },
    },
    geometry: {
      assetId,
      format: "glb",
      positions: new Float32Array(posOut),
      indices: new Uint32Array(idxOut),
      lines: new Float32Array(0),
      points: new Float32Array(0),
      bboxMin,
      bboxMax,
      sourceUnit: "m",
      scaleToMeters: 1.0,
    },
    diagnostics: diags,
  };
}
