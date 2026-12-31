import type { LengthUnit, Vec3 } from "../contracts/ir";
import type { OcctTessellationParams } from "./types";

interface OcctMesh {
  name?: string;
  color?: [number, number, number];
  brep_faces?: { first: number; last: number; color?: [number, number, number] | null }[];
  attributes?: {
    position?: { array: number[] };
    normal?: { array: number[] };
  };
  index?: { array: number[] };
}

interface OcctReadResult {
  success: boolean;
  root?: { name?: string; meshes?: number[]; children?: unknown[] };
  meshes?: OcctMesh[];
}

interface OcctModule {
  ReadStepFile(buffer: Uint8Array, params: Record<string, unknown> | null): OcctReadResult;
}

type OcctFactory = (cfg?: { locateFile?: (p: string) => string }) => Promise<OcctModule>;

declare global {
  interface Window {
    occtimportjs?: OcctFactory;
  }
}

export interface OcctStatus {
  available: boolean;
  source: "local_static_occt" | "user_loaded_files" | "not_installed";
  detail: string;
}

export interface OcctTessellationOutput {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  bboxMin: Vec3;
  bboxMax: Vec3;
  meshCount: number;
  faceCount: number;
  vertexCount: number;
  triangleCount: number;
}

const UNIT_TO_OCCT: Record<LengthUnit, string> = {
  mm: "millimeter",
  cm: "centimeter",
  m: "meter",
  in: "inch",
  ft: "foot",
};

let cachedInstance: Promise<OcctModule> | null = null;
let cachedSource: OcctStatus["source"] = "not_installed";
let customBlobUrls: { jsUrl: string; wasmUrl: string } | null = null;

/**
 * Registers user-supplied local `occt-import-js.js` + `occt-import-js.wasm` files
 * (from a local build or npm package) without any network/CDN request.
 */
export function registerLocalOcctFiles(jsFile: File, wasmFile: File): void {
  if (customBlobUrls) {
    URL.revokeObjectURL(customBlobUrls.jsUrl);
    URL.revokeObjectURL(customBlobUrls.wasmUrl);
  }
  customBlobUrls = {
    jsUrl: URL.createObjectURL(jsFile),
    wasmUrl: URL.createObjectURL(wasmFile),
  };
  cachedInstance = null;
  cachedSource = "user_loaded_files";
}

function loadClassicScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = url;
    sc.async = true;
    sc.onload = () => resolve();
    sc.onerror = () => reject(new Error(`Failed to load local script: ${url}`));
    document.head.appendChild(sc);
  });
}

/**
 * Probes whether a local OCCT runtime is hosted at `./occt/occt-import-js.wasm`
 * or loaded by the user. Never calls external CDNs.
 */
export async function probeLocalOcct(baseUrl = "./occt/"): Promise<OcctStatus> {
  if (customBlobUrls) {
    return {
      available: true,
      source: "user_loaded_files",
      detail: "User-supplied local occt-import-js.js + .wasm registered in memory.",
    };
  }
  const clean = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  try {
    const res = await fetch(`${clean}occt-import-js.wasm`, { method: "HEAD" });
    if (res.ok) {
      return {
        available: true,
        source: "local_static_occt",
        detail: `Local OCCT WASM detected at ${clean}occt-import-js.wasm.`,
      };
    }
  } catch {
    // Expected on file:// or when optional public/occt/ was not copied
  }
  return {
    available: false,
    source: "not_installed",
    detail: "No local ./occt/occt-import-js.wasm found. Run `npm install occt-import-js@0.0.23 && npm run setup:occt` or drop local occt-import-js.js + .wasm files.",
  };
}

async function getOcctModule(baseUrl = "./occt/"): Promise<OcctModule | null> {
  if (cachedInstance) return cachedInstance;
  const clean = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const jsUrl = customBlobUrls ? customBlobUrls.jsUrl : `${clean}occt-import-js.js`;
  const wasmUrl = customBlobUrls ? customBlobUrls.wasmUrl : `${clean}occt-import-js.wasm`;

  if (!customBlobUrls) {
    const probe = await probeLocalOcct(clean);
    if (!probe.available) return null;
  }

  cachedInstance = (async () => {
    if (typeof window.occtimportjs !== "function") {
      await loadClassicScript(jsUrl);
    }
    if (typeof window.occtimportjs !== "function") {
      throw new Error("Local occt-import-js.js loaded but window.occtimportjs factory was not exported.");
    }
    cachedSource = customBlobUrls ? "user_loaded_files" : "local_static_occt";
    return window.occtimportjs({
      locateFile: (file: string) => (file.endsWith(".wasm") ? wasmUrl : `${clean}${file}`),
    });
  })();

  try {
    return await cachedInstance;
  } catch {
    cachedInstance = null;
    cachedSource = "not_installed";
    return null;
  }
}

export function getOcctSource(): OcctStatus["source"] {
  return cachedSource;
}

/**
 * Tessellates a STEP buffer via local `occt-import-js` (0.0.23) into merged Three.js-ready
 * Float32 positions/normals and Uint32 indices in the requested scene unit.
 * Returns `null` cleanly if no local OCCT runtime is available.
 */
export async function tryTessellateStepWithOcct(
  buffer: ArrayBuffer,
  targetSceneUnit: LengthUnit,
  params?: OcctTessellationParams
): Promise<OcctTessellationOutput | null> {
  const occt = await getOcctModule(params?.runtimeBaseUrl ?? "./occt/");
  if (!occt) return null;

  const occtParams = {
    linearUnit: UNIT_TO_OCCT[targetSceneUnit] ?? "meter",
    linearDeflectionType: "bounding_box_ratio",
    linearDeflection: params?.linearDeflection ?? 0.001,
    angularDeflection: params?.angularDeflection ?? 0.5,
  };

  const result = occt.ReadStepFile(new Uint8Array(buffer), occtParams);
  if (!result || !result.success || !Array.isArray(result.meshes) || result.meshes.length === 0) {
    return null;
  }

  const posOut: number[] = [];
  const normOut: number[] = [];
  const idxOut: number[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let faceCount = 0;

  for (const mesh of result.meshes) {
    const pos = mesh.attributes?.position?.array;
    if (!pos || pos.length < 9) continue;
    const norm = mesh.attributes?.normal?.array;
    const idx = mesh.index?.array;
    const vBase = posOut.length / 3;
    const vCount = Math.floor(pos.length / 3);

    for (let i = 0; i < vCount; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      posOut.push(x, y, z);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      if (norm && norm.length >= (i + 1) * 3) {
        normOut.push(norm[i * 3], norm[i * 3 + 1], norm[i * 3 + 2]);
      } else {
        normOut.push(0, 1, 0);
      }
    }

    if (idx && idx.length >= 3) {
      for (let i = 0; i < idx.length; i++) idxOut.push(vBase + idx[i]);
    } else {
      for (let i = 0; i < vCount; i++) idxOut.push(vBase + i);
    }
    faceCount += mesh.brep_faces?.length ?? 0;
  }

  if (posOut.length < 9 || idxOut.length < 3) return null;

  return {
    positions: new Float32Array(posOut),
    normals: new Float32Array(normOut),
    indices: new Uint32Array(idxOut),
    bboxMin: [minX, minY, minZ],
    bboxMax: [maxX, maxY, maxZ],
    meshCount: result.meshes.length,
    faceCount,
    vertexCount: posOut.length / 3,
    triangleCount: Math.floor(idxOut.length / 3),
  };
}
