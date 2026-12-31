import { expect, it } from 'vitest';
import { buildPart } from '../../src/contracts/shared/mesh.mjs';
import { validateSceneIr } from '../../src/contracts/validate';
import scene from '../../examples/blank_starter.scene.json';

it('retains the editor coordinate frame and rejects malformed shared triangles before rendering', () => {
  const geom = {positions:[0,0,0,1,0,0,0,1,0], indices:[0,1,2],
    matrix:[0,1,0,0,1,0,0,0,0,0,1,0,4,5,6,1]};
  const mesh=buildPart(geom);
  expect(mesh.position).toEqual([4,5,6]);
  expect([...mesh.positions]).toEqual([0,0,0,0,1,0,1,0,0]);
  expect([...mesh.indices]).toEqual([0,2,1]);
  const shared = {...scene, nodes:[{...scene.nodes[0],kind:'shared_mesh',geom}]};
  expect(validateSceneIr(shared).ok).toBe(true);
  geom.indices[0]=3;
  expect(validateSceneIr(shared).ok).toBe(false);
});
