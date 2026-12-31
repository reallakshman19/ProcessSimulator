export type Mesh = {positions:number[]; indices:number[]; matrix:number[]};
export const geometryVersion: "shared-mesh-v1";
export function validateMesh(mesh:unknown): number;
export function indexedNormals(p:Float32Array, i:Uint32Array):Float32Array;
export function buildPart(mesh:unknown):{
  positions:Float32Array; indices:Uint32Array; normals:Float32Array; position:[number,number,number]
};
