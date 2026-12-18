import { Group, InstancedMesh, LOD, Matrix4, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { landscape } from '../src/rendering/landscape.ts';
import { Track, trackIds } from '../src/track/track.ts';

it.each(trackIds)('verankert den Wald von %s auf Vorbergen und Berghängen abseits der Strecke', id => {
  const track = new Track(id), group = new Group();
  landscape(track, group);
  const ground = group.children[0];
  group.updateMatrixWorld(true);
  const matrix = new Matrix4(), position = new Vector3(), above = new Vector3();
  const ray = new Raycaster(above, new Vector3(0, -1, 0));
  const samples = { foothills: 0, mountains: 0 };
  for (const cell of group.children) {
    if (!(cell instanceof LOD)) continue;
    const trees = cell.levels[0].object;
    if (!(trees instanceof InstancedMesh)) continue;
    for (let i = 0; i < trees.count; i++) {
      trees.getMatrixAt(i, matrix);
      position.setFromMatrixPosition(matrix).add(cell.position);
      expect(track.nodes.some(node => (node.x - position.x) ** 2 + (node.z - position.z) ** 2 < 32 ** 2)).toBe(false);
      const radius = Math.hypot(position.x, position.z);
      const area = radius < 300 && position.y > 4 ? 'foothills' : radius > 400 && position.y > 44 ? 'mountains' : undefined;
      if (!area || samples[area] >= 12) continue;
      above.set(position.x, 330, position.z);
      ray.ray.origin.copy(above);
      const hit = ray.intersectObject(ground, false)[0];
      expect(hit?.point.y).toBeCloseTo(position.y + 0.1, 3);
      samples[area]++;
    }
  }
  expect(samples).toEqual({ foothills: 12, mountains: 12 });
});
