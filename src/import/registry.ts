import type { ParsedGeometryBundle } from "./types";

/**
 * In-memory zero-copy TypedArray store for imported GLB/DXF/STEP geometry.
 * Keeps large binary meshes out of exported JSON IR documents while letting
 * Three.js BufferGeometry bind directly to parsed Float32/Uint32 slabs.
 */
class ImportedAssetRegistry {
  private map = new Map<string, ParsedGeometryBundle>();

  set(bundle: ParsedGeometryBundle): void {
    this.map.set(bundle.assetId, bundle);
  }

  get(assetId: string): ParsedGeometryBundle | undefined {
    return this.map.get(assetId);
  }

  has(assetId: string): boolean {
    return this.map.has(assetId);
  }

  list(): ParsedGeometryBundle[] {
    return Array.from(this.map.values());
  }

  delete(assetId: string): void {
    this.map.delete(assetId);
  }

  clear(): void {
    this.map.clear();
  }
}

export const assetRegistry = new ImportedAssetRegistry();
