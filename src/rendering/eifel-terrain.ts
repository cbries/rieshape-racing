import { clamp, lerp, random } from '../core/math.ts';
import dem from '../track/eifel.json' with { type: 'json' };
import { elevation } from '../track/track.ts';
import type { Track, Waypoint } from '../track/track.ts';

export interface TileRequest { x: number; z: number; size: number; divisions: number }
export interface Tile extends TileRequest { heights: Float32Array; trees: Float32Array }

// Use the triangles rendered by terrainMesh, not the bilinear DEM, to anchor objects.
export function tileHeight(tile: Omit<Tile, 'trees'>, x: number, z: number) {
  const { heights, divisions, size } = tile, stride = divisions + 1;
  const u = (x - tile.x) * divisions / size, v = (z - tile.z) * divisions / size;
  const i = Math.min(Math.floor(u), divisions - 1), j = Math.min(Math.floor(v), divisions - 1);
  const k = j * stride + i, a = u - i, b = v - j;
  return a + b <= 1 ? heights[k] * (1 - a - b) + a * heights[k + 1] + b * heights[k + stride]
    : heights[k + stride + 1] * (a + b - 1) + (1 - a) * heights[k + stride] + (1 - b) * heights[k + 1];
}

function ground(x: number, z: number) {
  const u = clamp((x - dem.west) / dem.step, 0, dem.decimetres[0].length - 1.001);
  const v = clamp((z - dem.top) / dem.step, 0, dem.decimetres.length - 1.001);
  const i = Math.floor(u), j = Math.floor(v);
  const row = (a: number[]) => lerp(a[i], a[i + 1], u - i);
  return lerp(row(dem.decimetres[j]), row(dem.decimetres[j + 1]), v - j) / 10;
}

// Only the worker needs the regional raster and the spatial index of nearby roads.
export class EifelTerrain {
  private readonly cells = new Map<number, Waypoint[]>();

  constructor(track: Track) {
    for (const p of track.nodes) {
      const key = Math.floor(p.x / 48) * 1024 + Math.floor(p.z / 48);
      const cell = this.cells.get(key);
      if (cell) cell.push(p);
      else this.cells.set(key, [p]);
    }
  }

  nearest(x: number, z: number) {
    let distance = 48 ** 2, road: Waypoint | undefined;
    const key = Math.floor(x / 48) * 1024 + Math.floor(z / 48);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cell = this.cells.get(key + i * 1024 + j);
      if (!cell) continue;
      for (const p of cell) {
        const d = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d < distance) { distance = d; road = p; }
      }
    }
    return { road, distance: Math.sqrt(distance) };
  }

  private height(x: number, z: number, resolution: number) {
    const raw = ground(x, z), { road, distance } = this.nearest(x, z);
    if (!road) return raw;
    const dx = x - road.x, dz = z - road.z;
    const lateral = dx * Math.cos(road.h) - dz * Math.sin(road.h);
    const along = dx * Math.sin(road.h) + dz * Math.cos(road.h);
    // A terrain triangle spanning the inner lip of a banked slab cuts across the trough.
    const bed = elevation(road, lateral) + road.grade * along - 0.8 - 2 * road.bowl - Math.max(0, resolution - 6) * 0.14;
    const t = clamp((distance - road.rail - resolution) / (47 - road.rail - resolution), 0, 1);
    return lerp(bed, raw, t * t * (3 - 2 * t));
  }

  build(request: TileRequest): Tile {
    const { x, z, size, divisions } = request, stride = divisions + 1, step = size / divisions;
    const heights = new Float32Array(stride * stride);
    for (let j = 0; j <= divisions; j++) for (let i = 0; i <= divisions; i++) {
      heights[j * stride + i] = this.height(x + i * step, z + j * step, step);
    }
    const surface = { ...request, heights };
    const rng = random(10337 + x * 65537 + z), trees: number[] = [];
    for (let j = 0; j < size; j += 6) for (let i = 0; i < size; i += 6) {
      const tx = x + i + 6 * rng(), tz = z + j + 6 * rng();
      const roll = rng(), species = rng(), scale = 0.92 + 1.05 * rng(), turn = rng() * Math.PI * 2;
      const cover = 0.74 + 0.37 * Math.sin(tx / 69 + tz / 55) + 0.26 * Math.sin(tz / 35 - tx / 87);
      if (roll > cover || Math.hypot(tx + 564, tz - 847) < 48) continue;
      const { road, distance } = this.nearest(tx, tz);
      const shrub = species < 0.13;
      if (road && (distance < road.rail + (shrub ? 4 : 7) || road.s < 50 || road.s > 20770 ||
          Math.abs(road.s - 14200) < 110 || Math.abs(road.s - 14920) < 95 ||
          Math.abs(road.s - 8000) < 90 || Math.abs(road.s - 18400) < 220)) continue;
      trees.push(tx, tileHeight(surface, tx, tz), tz, shrub ? 0 : species < 0.41 ? 1 : 2, scale, turn);
    }
    return { ...surface, trees: new Float32Array(trees) };
  }
}
