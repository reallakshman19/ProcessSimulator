// Match indexed BufferGeometry vertex normals without a Three.js dependency.
export function indexedNormals(positions,indices){
 const normals=new Float32Array(positions.length);
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3,ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2],vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2],x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
  for(const j of [a,b,c]){normals[j]+=x;normals[j+1]+=y;normals[j+2]+=z;}
 }
 for(let i=0;i<normals.length;i+=3){const l=Math.hypot(normals[i],normals[i+1],normals[i+2]);if(l){normals[i]/=l;normals[i+1]/=l;normals[i+2]/=l;}}
 return normals;
}

// Portable packet v1. Column-major affine transform, local vertices, Y-up metres.
// Keep all renderer objects out of this module so it also works in workers.
export const geometryVersion = 'shared-mesh-v1';

export function validateMesh(mesh) {
  const {positions: p, indices: ix, matrix: m} = mesh ?? {};
  if (!Array.isArray(p) || p.length < 9 || p.length % 3 || p.length > 3000000 ||
      !p.every(v => Number.isFinite(v) && Math.abs(v) <= 1e9))
    throw Error('Invalid mesh positions');
  if (!Array.isArray(ix) || !ix.length || ix.length % 3 || ix.length > 6000000 ||
      !ix.every(i => Number.isInteger(i) && i >= 0 && i < p.length / 3))
    throw Error('Invalid triangle indices');
  if (!Array.isArray(m) || m.length !== 16 || !m.every(v => Number.isFinite(v) && Math.abs(v) <= 1e9)
      || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1)
    throw Error('Invalid part transform');
  const det = m[0]*(m[5]*m[10]-m[9]*m[6]) - m[4]*(m[1]*m[10]-m[9]*m[2]) + m[8]*(m[1]*m[6]-m[5]*m[2]);
  if (!det) throw Error('Singular part transform');
  return det;
}

export function buildPart(mesh) {
  const det = validateMesh(mesh);
  const {positions: p, matrix: m} = mesh;
  const positions = new Float32Array(p.length);
  const indices = Uint32Array.from(mesh.indices);
  for (let i=0; i<p.length; i+=3) {
    for (let j=0; j<3; j++)
      positions[i+j] = m[j]*p[i] + m[4+j]*p[i+1] + m[8+j]*p[i+2];
  }
  // Baking a reflection into vertices also changes front-face winding.
  if (det < 0) for (let i=0; i<indices.length; i+=3)
    [indices[i+1], indices[i+2]] = [indices[i+2], indices[i+1]];
  return {positions, indices, normals:indexedNormals(positions,indices), position:m.slice(12,15)};
}
