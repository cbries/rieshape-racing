import { Group, InstancedMesh, LOD, Matrix4, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { landscape } from '../src/rendering/landscape.ts';
import { EifelTerrain, tileHeight } from '../src/rendering/eifel-terrain.ts';
import type { Tile } from '../src/rendering/eifel-terrain.ts';
import { tileSize } from '../src/rendering/eifel.ts';
import { concrete, Track, trackIds } from '../src/track/track.ts';

it.each(trackIds.filter(id => id !== 'nordschleife' && id !== 'monaco'))('verankert den Wald von %s auf Vorbergen und Berghängen abseits der Strecke', id => {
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

it('spart auch in engen Kehren beide Fahrbahnen aus und erzeugt die Eifelkacheln reproduzierbar', () => {
  const track = new Track('nordschleife'), terrain = new EifelTerrain(track);
  let trees = 0, clearance = Infinity;
  for (const section of track.sections) {
    const p = track.at(section.s);
    const request = { x: Math.floor(p.x / tileSize) * tileSize, z: Math.floor(p.z / tileSize) * tileSize, size: tileSize, divisions: 32 };
    const tile = terrain.build(request);
    if (!section.s) expect(tile).toEqual(terrain.build(request));
    for (let i = 0; i < tile.trees.length; i += 6) {
      const { road, distance } = terrain.nearest(tile.trees[i], tile.trees[i + 2]);
      if (road) clearance = Math.min(clearance, distance - road.rail);
      trees++;
    }
  }
  expect(trees).toBeGreaterThan(10000);
  expect(clearance).toBeGreaterThan(3.99);
});

it('hält die Gelände-Dreiecke unter den Innenkanten beider Karussells', () => {
  const track = new Track('nordschleife'), terrain = new EifelTerrain(track);
  const point = { x: 0, y: 0, z: 0, h: 0 };
  for (const divisions of [8, 32]) {
    const tiles = new Map<string, Tile>();
    let clearance = Infinity;
    for (const p of track.nodes) if (p.bowl) for (let offset = 0; offset < track.step; offset += 0.25) {
      track.point(p.s + offset, concrete.inner, point);
      const x = Math.floor(point.x / tileSize) * tileSize, z = Math.floor(point.z / tileSize) * tileSize;
      const key = `${x}:${z}`;
      const tile = tiles.get(key) ?? terrain.build({ x, z, size: tileSize, divisions });
      tiles.set(key, tile);
      clearance = Math.min(clearance, point.y - tileHeight(tile, point.x, point.z));
    }
    expect(clearance).toBeGreaterThan(0.1);
  }
});
