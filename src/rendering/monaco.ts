import * as T from 'three';
import type { Track } from '../track/track.ts';
import city from '../track/monaco-city.json' with { type: 'json' };

export interface KeepOut { x: number; z: number; h: number; halfLat: number; halfAlong: number; y: number }

export interface MonacoCity {
  update(time: number): void;
  night(on: boolean): void;
  dispose(): void;
  ground(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  waterDistance(s: number, side: number, from: number, to: number): number;
  readonly counts: { buildings: number; boats: number; trees: number; piers: number; pools: number };
}

type V3 = readonly [number, number, number];
type Grid = { origin: number[]; step: number; size: number[]; dm: number[] };

const [AX0, AZ0, AX1, AZ1] = city.area;
const AW = AX1 - AX0, AH = AZ1 - AZ0;
const FX = AX0 - 20, FZ = AZ0 - 20, FW = AW + 40, FH = AH + 40;

export const decode = (data: readonly number[], from = 0) => {
  const out = new Float64Array(data.length - from);
  let x = 0, z = 0;
  for (let i = from; i + 1 < data.length; i += 2) {
    x += data[i];
    z += data[i + 1];
    out[i - from] = x / 10;
    out[i - from + 1] = z / 10;
  }
  return out;
};

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export function inside(ring: ArrayLike<number>, x: number, z: number, count = ring.length) {
  let hit = false;
  for (let i = 0, j = count - 2; i < count; j = i, i += 2) {
    const zi = ring[i + 1], zj = ring[j + 1];
    if (zi > z !== zj > z && x < ring[j] + (z - zj) * (ring[i] - ring[j]) / (zi - zj)) hit = !hit;
  }
  return hit;
}

export function segment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

export function keepOutDistance(zone: KeepOut, x: number, z: number) {
  const dx = x - zone.x, dz = z - zone.z, c = Math.cos(zone.h), s = Math.sin(zone.h);
  const lateral = dx * c - dz * s, along = dx * s + dz * c;
  return Math.hypot(Math.max(0, Math.abs(lateral) - zone.halfLat), Math.max(0, Math.abs(along) - zone.halfAlong));
}

export function sampler(grid: Grid) {
  const [ox, oz] = grid.origin, [cols, rows] = grid.size, step = grid.step, dm = grid.dm;
  return (x: number, z: number) => {
    const fx = Math.min(cols - 1.000001, Math.max(0, (x - ox) / step));
    const fz = Math.min(rows - 1.000001, Math.max(0, (z - oz) / step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * cols + i;
    return ((dm[k] * (1 - u) + dm[k + 1] * u) * (1 - v) + (dm[k + cols] * (1 - u) + dm[k + cols + 1] * u) * v) / 10;
  };
}

export class Raster {
  readonly data: Uint8Array;
  readonly x: number;
  readonly z: number;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  private readonly crossings: number[] = [];
  private readonly scratch = new Float64Array(16);

  constructor(x: number, z: number, cols: number, rows: number, cell = 1) {
    this.x = x;
    this.z = z;
    this.cols = cols;
    this.rows = rows;
    this.cell = cell;
    this.data = new Uint8Array(cols * rows);
  }

  fill(ring: ArrayLike<number>, count = ring.length, value = 255) {
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 1; i < count; i += 2) {
      minZ = Math.min(minZ, ring[i]);
      maxZ = Math.max(maxZ, ring[i]);
    }
    const j0 = Math.max(0, Math.ceil((minZ - this.z) / this.cell - 0.5));
    const j1 = Math.min(this.rows - 1, Math.floor((maxZ - this.z) / this.cell - 0.5));
    const xs = this.crossings;
    for (let j = j0; j <= j1; j++) {
      const z = this.z + (j + 0.5) * this.cell;
      xs.length = 0;
      for (let i = 0, k = count - 2; i < count; k = i, i += 2) {
        const za = ring[k + 1], zb = ring[i + 1];
        if (za > z !== zb > z) xs.push(ring[k] + (z - za) * (ring[i] - ring[k]) / (zb - za));
      }
      xs.sort((a, b) => a - b);
      const row = j * this.cols;
      for (let n = 0; n + 1 < xs.length; n += 2) {
        const i0 = Math.max(0, Math.ceil((xs[n] - this.x) / this.cell - 0.5));
        const i1 = Math.min(this.cols - 1, Math.floor((xs[n + 1] - this.x) / this.cell - 0.5));
        for (let i = i0; i <= i1; i++) this.data[row + i] = value;
      }
    }
  }

  line(points: ArrayLike<number>, width: number, value = 255) {
    const r = width / 2, q = this.scratch;
    for (let i = 0; i + 3 < points.length; i += 2) {
      const ax = points[i], az = points[i + 1], bx = points[i + 2], bz = points[i + 3];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) continue;
      const nx = (bz - az) / l * r, nz = -(bx - ax) / l * r;
      q[0] = ax + nx; q[1] = az + nz; q[2] = bx + nx; q[3] = bz + nz;
      q[4] = bx - nx; q[5] = bz - nz; q[6] = ax - nx; q[7] = az - nz;
      this.fill(q, 8, value);
    }
    for (let i = 0; i + 1 < points.length; i += 2) {
      for (let k = 0; k < 8; k++) {
        const a = (k + 0.5) * Math.PI / 4;
        q[k * 2] = points[i] + Math.cos(a) * r * 1.0824;
        q[k * 2 + 1] = points[i + 1] + Math.sin(a) * r * 1.0824;
      }
      this.fill(q, 16, value);
    }
  }

  get(x: number, z: number) {
    const i = Math.floor((x - this.x) / this.cell), j = Math.floor((z - this.z) / this.cell);
    return i >= 0 && j >= 0 && i < this.cols && j < this.rows ? this.data[j * this.cols + i] : 0;
  }
}

export class Mesher {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];

  tri(a: V3, b: V3, c: V3, rgb: T.Color, hint?: V3) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      [b, c] = [c, b];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    for (const p of [a, b, c]) {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(nx / l, ny / l, nz / l);
      this.color.push(rgb.r, rgb.g, rgb.b);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, rgb: T.Color, hint?: V3) {
    this.tri(a, b, c, rgb, hint);
    this.tri(a, c, d, rgb, hint);
  }

  get size() { return this.position.length / 3; }

  geometry() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    return geometry;
  }
}

const rgb = (hex: number) => new T.Color(hex);

const CELL = 24, REACH = 42;

export class Land {
  readonly track: Track;
  readonly keepOut: readonly KeepOut[];
  readonly water = new Raster(FX, FZ, FW, FH, 1);
  readonly sea = decode(city.sea[0]);
  readonly near = { d: Infinity, y: 0, s: 0, rail: 0 };
  private readonly relief = sampler(city.relief);
  private readonly hinterland = sampler(city.hinterland);
  private readonly rocher: Float64Array;
  private readonly rocherTop = city.rocher.top / 10;
  private readonly rocherBox: readonly number[];
  private readonly buckets: Int32Array[];
  private readonly hx: number;
  private readonly hz: number;
  private readonly hcols: number;
  private readonly hrows: number;
  private readonly distance: Float64Array;
  private readonly param: Float64Array;

  constructor(track: Track, keepOut: readonly KeepOut[]) {
    this.track = track;
    this.keepOut = keepOut;
    this.water.fill(this.sea);
    this.rocher = new Float64Array(city.rocher.ring.map((v, i) => i % 3 === 2 ? v : v / 10));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < this.rocher.length; i += 3) {
      x0 = Math.min(x0, this.rocher[i]);
      x1 = Math.max(x1, this.rocher[i]);
      z0 = Math.min(z0, this.rocher[i + 1]);
      z1 = Math.max(z1, this.rocher[i + 1]);
    }
    this.rocherBox = [x0 - 46, z0 - 46, x1 + 46, z1 + 46];
    const nodes = track.nodes, n = nodes.length;
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const p of nodes) {
      bx0 = Math.min(bx0, p.x);
      bx1 = Math.max(bx1, p.x);
      bz0 = Math.min(bz0, p.z);
      bz1 = Math.max(bz1, p.z);
    }
    this.hx = bx0 - REACH - CELL;
    this.hz = bz0 - REACH - CELL;
    this.hcols = Math.ceil((bx1 - bx0 + 2 * (REACH + CELL)) / CELL);
    this.hrows = Math.ceil((bz1 - bz0 + 2 * (REACH + CELL)) / CELL);
    const lists: number[][] = Array.from({ length: this.hcols * this.hrows }, () => []);
    for (let k = 0; k < n; k++) {
      const a = nodes[k], b = nodes[(k + 1) % n];
      const i0 = Math.floor((Math.min(a.x, b.x) - REACH - this.hx) / CELL);
      const i1 = Math.floor((Math.max(a.x, b.x) + REACH - this.hx) / CELL);
      const j0 = Math.floor((Math.min(a.z, b.z) - REACH - this.hz) / CELL);
      const j1 = Math.floor((Math.max(a.z, b.z) + REACH - this.hz) / CELL);
      for (let j = Math.max(0, j0); j <= Math.min(this.hrows - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(this.hcols - 1, i1); i++) lists[j * this.hcols + i].push(k);
    }
    this.buckets = lists.map(list => Int32Array.from(list));
    const most = Math.max(1, ...this.buckets.map(list => list.length));
    this.distance = new Float64Array(most);
    this.param = new Float64Array(most);
  }

  isWater(x: number, z: number) {
    if (x >= FX && z >= FZ && x < FX + FW && z < FZ + FH) return this.water.get(x, z) > 0;
    return this.hinterland(x, z) <= -2.9;
  }

  base(x: number, z: number) {
    const inArea = x >= AX0 && x <= AX1 && z >= AZ0 && z <= AZ1;
    return Math.max(inArea ? this.relief(x, z) : this.hinterland(x, z), this.rock(x, z));
  }

  ground(x: number, z: number) {
    const base = this.base(x, z);
    const target = this.corridor(x, z);
    let h = base;
    if (this.near.d < REACH) h += (target - base) * (1 - smooth(this.near.rail + 7, REACH, this.near.d));
    for (const zone of this.keepOut) {
      const d = keepOutDistance(zone, x, z);
      if (d < 2.5) h += (zone.y - h) * (1 - smooth(0, 2.5, d));
    }
    return h;
  }

  waterDistance(s: number, side: number, from: number, to: number) {
    const p = { x: 0, y: 0, z: 0, h: 0 };
    for (let lateral = from; lateral <= to; lateral += 0.5) {
      this.track.point(s, side * lateral, p);
      if (this.isWater(p.x, p.z)) return lateral;
    }
    return Infinity;
  }

  private rock(x: number, z: number) {
    const [x0, z0, x1, z1] = this.rocherBox;
    if (x < x0 || x > x1 || z < z0 || z > z1) return -Infinity;
    const r = this.rocher, n = r.length;
    let hit = false;
    for (let i = 0, j = n - 3; i < n; j = i, i += 3) {
      if (r[i + 1] > z !== r[j + 1] > z && x < r[j] + (z - r[j + 1]) * (r[i] - r[j]) / (r[i + 1] - r[j + 1])) hit = !hit;
    }
    if (hit) return this.rocherTop;
    let best = -Infinity;
    for (let i = 0; i < n; i += 3) {
      const j = (i + 3) % n, width = r[i + 2] ? 45 : 9;
      const d = segment(x, z, r[i], r[i + 1], r[j], r[j + 1]);
      if (d < width) best = Math.max(best, this.rocherTop * (1 - smooth(0, width, d)));
    }
    return best;
  }

  private corridor(x: number, z: number) {
    const near = this.near;
    near.d = Infinity;
    const i = Math.floor((x - this.hx) / CELL), j = Math.floor((z - this.hz) / CELL);
    if (i < 0 || j < 0 || i >= this.hcols || j >= this.hrows) return 0;
    const list = this.buckets[j * this.hcols + i], count = list.length;
    if (!count) return 0;
    const nodes = this.track.nodes, n = nodes.length, distance = this.distance, param = this.param;
    for (let m = 0; m < count; m++) {
      const a = nodes[list[m]], b = nodes[(list[m] + 1) % n];
      const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz;
      const t = l > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l)) : 0;
      distance[m] = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
      param[m] = t;
    }
    const tunnel = this.track.tunnel;
    let weights = 0, sum = 0;
    for (let m = 0; m < count; m++) {
      const k = list[m], d = distance[m];
      const prev = m > 0 ? m - 1 : count - 1, next = m + 1 < count ? m + 1 : 0;
      if (prev !== m && list[prev] === (k + n - 1) % n && distance[prev] < d) continue;
      if (next !== m && list[next] === (k + 1) % n && distance[next] <= d) continue;
      const a = nodes[k], b = nodes[(k + 1) % n], t = param[m];
      const y = a.y + (b.y - a.y) * t, s = a.s + t * this.track.step, rail = a.rail + (b.rail - a.rail) * t;
      let offset = -1 + smooth(rail + 2.5, rail + 6, d);
      if (tunnel) {
        const cover = Math.min(smooth(tunnel.start - 2, tunnel.start + 8, s), 1 - smooth(tunnel.end - 8, tunnel.end + 2, s));
        if (cover > 0) offset += (6.9 - offset) * cover;
      }
      const w = 1 / (d + 1) ** 4;
      weights += w;
      sum += w * (y + offset);
      if (d < near.d) {
        near.d = d;
        near.y = y;
        near.s = s;
        near.rail = rail;
      }
    }
    return weights > 0 ? sum / weights : 0;
  }
}

const NOISE = `
float cityHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cityNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cityHash(i), cityHash(i + vec2(1.0, 0.0)), f.x), mix(cityHash(i + vec2(0.0, 1.0)), cityHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

export function band(track: Track, s0: number, s1: number, left: number, right: number, spacing = 1) {
  const p = { x: 0, y: 0, z: 0, h: 0 }, out: number[] = [];
  const steps = Math.max(1, Math.ceil((s1 - s0) / spacing));
  for (let i = 0; i <= steps; i++) {
    track.point(s0 + (s1 - s0) * i / steps, left, p);
    out.push(p.x, p.z);
  }
  for (let i = steps; i >= 0; i--) {
    track.point(s0 + (s1 - s0) * i / steps, right, p);
    out.push(p.x, p.z);
  }
  return out;
}

function cityMask(land: Land) {
  const track = land.track, streets = new Raster(AX0, AZ0, AW, AH), parks = new Raster(AX0, AZ0, AW, AH);
  const sand = new Raster(AX0, AZ0, AW, AH), cut = new Raster(AX0, AZ0, AW, AH);
  for (const street of city.streets) streets.line(decode(street, 1), street[0] / 10);
  for (const park of city.parks) parks.fill(decode(park));
  for (const beach of city.sand) sand.fill(decode(beach));
  if (track.tunnel) {
    const { start, end } = track.tunnel;
    cut.fill(band(track, start - 8, start + 10, 9, -9));
    cut.fill(band(track, end - 10, end + 8, 9, -9));
  }
  const w = AW / 2, h = AH / 2, data = new Uint8Array(w * h * 4), water = land.water.data;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dz = 0; dz < 2; dz++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = i * 2 + dx, z = j * 2 + dz, k = z * AW + x;
          r += streets.data[k];
          b += parks.data[k];
          a += sand.data[k];
          if (!water[(z + 20) * FW + x + 20] && !cut.data[k]) g += 255;
        }
      }
      const o = (j * w + i) * 4;
      data[o] = r >> 2;
      data[o + 1] = g >> 2;
      data[o + 2] = b >> 2;
      data[o + 3] = a >> 2;
    }
  }
  const texture = new T.DataTexture(data, w, h, T.RGBAFormat);
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function groundMaterial(mask: T.Texture, solid: boolean) {
  const material = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  if (solid) material.defines = { CITY_SOLID: '' };
  material.onBeforeCompile = shader => {
    shader.uniforms.cityMask = { value: mask };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 cityWorld;\nvarying float citySlope;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        cityWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        citySlope = normalize(objectNormal).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D cityMask;
        varying vec3 cityWorld;
        varying float citySlope;
        ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 cityM = texture2D(cityMask, (cityWorld.xz - vec2(${AX0.toFixed(1)}, ${AZ0.toFixed(1)})) / vec2(${AW.toFixed(1)}, ${AH.toFixed(1)}));
        #ifndef CITY_SOLID
        if (cityM.g < 0.5) discard;
        #endif
        float cityN = 0.6 * cityNoise(cityWorld.xz * 0.45) + 0.4 * cityNoise(cityWorld.xz * 0.06);
        float cityFine = cityNoise(cityWorld.xz * 2.3);
        vec3 cityC = vec3(0.205, 0.19, 0.165) * (0.84 + 0.24 * cityN + 0.08 * cityFine);
        float cityPark = smoothstep(0.3, 0.7, cityM.b);
        cityC = mix(cityC, vec3(0.093, 0.162, 0.042) * (0.72 + 0.56 * cityN), cityPark);
        float citySand = smoothstep(0.3, 0.7, cityM.a);
        cityC = mix(cityC, vec3(0.69, 0.58, 0.37) * (0.92 + 0.12 * cityFine), citySand);
        float cityStreet = smoothstep(0.25, 0.6, cityM.r);
        cityC = mix(cityC, vec3(0.069, 0.074, 0.08) * (0.88 + 0.24 * cityN), cityStreet);
        float cityRock = 1.0 - smoothstep(0.62, 0.82, citySlope);
        float cityStrata = cityNoise(vec2((cityWorld.x + cityWorld.z) * 0.08, cityWorld.y * 0.9));
        cityC = mix(cityC, vec3(0.2, 0.18, 0.15) * (0.7 + 0.3 * cityN + 0.3 * cityStrata), cityRock);
        float cityRough = mix(mix(mix(0.86, 0.95, cityPark), 0.78, cityStreet), 0.96, cityRock);
        diffuseColor.rgb *= cityC;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = cityRough;');
  };
  material.customProgramCacheKey = () => solid ? 'monaco-ground-solid' : 'monaco-ground';
  return material;
}

function terrain(land: Land, material: T.Material, group: T.Group) {
  const step = 5, cols = AW / step, rows = AH / step, vc = cols + 1, vr = rows + 1;
  const height = new Float32Array(vc * vr);
  for (let j = 0; j < vr; j++) for (let i = 0; i < vc; i++) height[j * vc + i] = land.ground(AX0 + i * step, AZ0 + j * step);
  const dry = new Uint8Array(cols * rows), water = land.water.data;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let any = 0;
      for (let z = 0; z < step && !any; z++) {
        const row = (j * step + z + 20) * FW + i * step + 20;
        for (let x = 0; x < step; x++) if (!water[row + x]) { any = 1; break; }
      }
      dry[j * cols + i] = any;
    }
  }
  const keep = (i: number, j: number) => {
    for (let b = -1; b <= 1; b++) {
      for (let a = -1; a <= 1; a++) {
        const u = i + a, v = j + b;
        if (u >= 0 && v >= 0 && u < cols && v < rows && dry[v * cols + u]) return true;
      }
    }
    return false;
  };
  const at = (i: number, j: number) => height[Math.min(vr - 1, Math.max(0, j)) * vc + Math.min(vc - 1, Math.max(0, i))];
  const TILE = 60;
  for (let tj = 0; tj < rows; tj += TILE) {
    for (let ti = 0; ti < cols; ti += TILE) {
      const ci = Math.min(TILE, cols - ti), cj = Math.min(TILE, rows - tj), index: number[] = [];
      for (let j = 0; j < cj; j++) {
        for (let i = 0; i < ci; i++) {
          if (!keep(ti + i, tj + j)) continue;
          const a = j * (ci + 1) + i, b = a + 1, c = a + ci + 1, d = c + 1;
          index.push(a, c, b, b, c, d);
        }
      }
      if (!index.length) continue;
      const position = new Float32Array((ci + 1) * (cj + 1) * 3), normal = new Float32Array(position.length);
      for (let j = 0, o = 0; j <= cj; j++) {
        for (let i = 0; i <= ci; i++, o += 3) {
          const gi = ti + i, gj = tj + j;
          position[o] = AX0 + gi * step;
          position[o + 1] = at(gi, gj);
          position[o + 2] = AZ0 + gj * step;
          const nx = at(gi - 1, gj) - at(gi + 1, gj), ny = 2 * step, nz = at(gi, gj - 1) - at(gi, gj + 1);
          const l = Math.hypot(nx, ny, nz);
          normal[o] = nx / l;
          normal[o + 1] = ny / l;
          normal[o + 2] = nz / l;
        }
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new T.BufferAttribute(normal, 3));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      const mesh = new T.Mesh(geometry, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  const skirt = new Mesher(), white = rgb(0xffffff);
  const edge = (x0: number, z0: number, x1: number, z1: number, h0: number, h1: number, out: V3) =>
    skirt.quad([x0, h0, z0], [x1, h1, z1], [x1, h1 - 6, z1], [x0, h0 - 6, z0], white, out);
  for (let i = 0; i < cols; i++) {
    const x0 = AX0 + i * step, x1 = x0 + step;
    edge(x0, AZ0, x1, AZ0, at(i, 0), at(i + 1, 0), [0, 0, -1]);
    edge(x0, AZ1, x1, AZ1, at(i, rows), at(i + 1, rows), [0, 0, 1]);
  }
  for (let j = 0; j < rows; j++) {
    const z0 = AZ0 + j * step, z1 = z0 + step;
    edge(AX0, z0, AX0, z1, at(0, j), at(0, j + 1), [-1, 0, 0]);
    edge(AX1, z0, AX1, z1, at(cols, j), at(cols, j + 1), [1, 0, 0]);
  }
  group.add(new T.Mesh(skirt.geometry(), material));
}

function hinterland(group: T.Group) {
  const grid = city.hinterland, [ox, oz] = grid.origin, [cols, rows] = grid.size, step = grid.step;
  const position = new Float32Array(cols * rows * 3), color = new Float32Array(position.length);
  const built = rgb(0x8a8174), green = rgb(0x3a4a22), rock = rgb(0x6b6355), c = new T.Color();
  for (let j = 0, o = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, o += 3) {
      const y = grid.dm[j * cols + i] / 10, x = ox + i * step, z = oz + j * step;
      position[o] = x;
      position[o + 1] = y <= -2.9 ? -3 : y;
      position[o + 2] = z;
      const n = hash(i * 0.731 + j * 17.31);
      c.copy(built).lerp(green, Math.min(1, Math.max(0, (y - 60) / 120) + n * 0.35)).lerp(rock, n > 0.86 ? 0.45 : 0);
      c.multiplyScalar(0.82 + 0.3 * hash(i * 3.17 + j * 0.53));
      color[o] = c.r;
      color[o + 1] = c.g;
      color[o + 2] = c.b;
    }
  }
  const ia0 = Math.round((AX0 - ox) / step), ia1 = Math.round((AX1 - ox) / step);
  const ja0 = Math.round((AZ0 - oz) / step), ja1 = Math.round((AZ1 - oz) / step);
  const index: number[] = [];
  const sea = (k: number) => grid.dm[k] <= -29;
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < cols; i++) {
      if (i >= ia0 && i < ia1 && j >= ja0 && j < ja1) continue;
      const a = j * cols + i, b = a + 1, c2 = a + cols, d = c2 + 1;
      if (sea(a) && sea(b) && sea(c2) && sea(d)) continue;
      index.push(a, c2, b, b, c2, d);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(position, 3));
  geometry.setAttribute('color', new T.BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }));
  mesh.receiveShadow = true;
  group.add(mesh);
}

function waterNormals() {
  const size = 128, data = new Uint8Array(size * size * 4);
  const waves = [[3, 1, 0.9, 0.3], [-2, 4, 0.6, 1.7], [5, -3, 0.35, 2.9], [1, 7, 0.25, 4.1], [9, 2, 0.15, 0.7], [-6, -8, 0.12, 5.3]];
  for (let j = 0, o = 0; j < size; j++) {
    for (let i = 0; i < size; i++, o += 4) {
      let du = 0, dv = 0;
      for (const [fu, fv, a, phase] of waves) {
        const c = Math.cos(2 * Math.PI * (fu * i / size + fv * j / size) + phase) * a * 2 * Math.PI;
        du += c * fu;
        dv += c * fv;
      }
      const nx = -du * 0.006, ny = -dv * 0.006, l = Math.hypot(nx, ny, 1);
      data[o] = Math.round((nx / l * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(5200 / 28, 5200 / 28);
  texture.needsUpdate = true;
  return texture;
}

function sea(group: T.Group) {
  const normalMap = waterNormals();
  const material = new T.MeshStandardMaterial({
    color: 0x0d4a5e, roughness: 0.12, metalness: 0.05, normalMap, normalScale: new T.Vector2(0.5, 0.5),
  });
  const geometry = new T.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2).translate(380, 0, -220);
  const mesh = new T.Mesh(geometry, material);
  mesh.receiveShadow = true;
  group.add(mesh);
  return normalMap;
}

const QUAY = rgb(0xb5a993), CLIFF = rgb(0x6e6152), BEACH = rgb(0xcdb27e);

function quays(land: Land, props: Mesher) {
  const ring = land.sea, n = ring.length / 2, sand = city.sand.map(beach => decode(beach));
  const ex = new Float64Array(n), ez = new Float64Array(n), mx = new Float64Array(n), mz = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const b = (k + 1) % n, dx = ring[b * 2] - ring[k * 2], dz = ring[b * 2 + 1] - ring[k * 2 + 1], l = Math.hypot(dx, dz) || 1;
    ex[k] = dz / l;
    ez[k] = -dx / l;
  }
  for (let k = 0; k < n; k++) {
    const p = (k + n - 1) % n;
    let x = ex[p] + ex[k], z = ez[p] + ez[k];
    const l = Math.hypot(x, z) || 1;
    x /= l;
    z /= l;
    const c = Math.max(0.4, x * ex[k] + z * ez[k]);
    mx[k] = x / c;
    mz[k] = z / c;
  }
  const inArea = (k: number) => ring[k * 2] >= AX0 && ring[k * 2] <= AX1 && ring[k * 2 + 1] >= AZ0 && ring[k * 2 + 1] <= AZ1;
  const top = new Float64Array(n), back = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    if (!inArea(k)) continue;
    const x = ring[k * 2] - mx[k] * 1.25, z = ring[k * 2 + 1] - mz[k] * 1.25;
    back[k] = land.ground(x, z);
    top[k] = back[k] + 0.2;
    if (land.near.d < land.near.rail + 7.5) top[k] = Math.max(top[k], land.near.y + 0.17);
  }
  for (let k = 0; k < n; k++) {
    const b = (k + 1) % n;
    if (!inArea(k) || !inArea(b)) continue;
    const ax = ring[k * 2], az = ring[k * 2 + 1], bx = ring[b * 2], bz = ring[b * 2 + 1];
    const out: V3 = [ex[k], 0, ez[k]], into: V3 = [-ex[k], 0, -ez[k]];
    const cx = (ax + bx) / 2 - ex[k] * 2, cz = (az + bz) / 2 - ez[k] * 2;
    if (sand.some(beach => inside(beach, cx, cz))) {
      props.quad([ax, back[k], az], [bx, back[b], bz], [bx + mx[b] * 4.5, -1.5, bz + mz[b] * 4.5], [ax + mx[k] * 4.5, -1.5, az + mz[k] * 4.5], BEACH, [0, 1, 0]);
      continue;
    }
    const color = Math.max(top[k], top[b]) > 8 ? CLIFF : QUAY;
    const fa: V3 = [ax + mx[k] * 0.25, 0, az + mz[k] * 0.25], fb: V3 = [bx + mx[b] * 0.25, 0, bz + mz[b] * 0.25];
    const ba: V3 = [ax - mx[k] * 1.25, 0, az - mz[k] * 1.25], bb: V3 = [bx - mx[b] * 1.25, 0, bz - mz[b] * 1.25];
    props.quad([fa[0], -2.5, fa[2]], [fb[0], -2.5, fb[2]], [fb[0], top[b], fb[2]], [fa[0], top[k], fa[2]], color, out);
    props.quad([fa[0], top[k], fa[2]], [fb[0], top[b], fb[2]], [bb[0], top[b], bb[2]], [ba[0], top[k], ba[2]], color, [0, 1, 0]);
    props.quad([ba[0], top[k], ba[2]], [bb[0], top[b], bb[2]], [bb[0], back[b] - 0.6, bb[2]], [ba[0], back[k] - 0.6, ba[2]], color, into);
  }
}

const roof = (ring: ArrayLike<number>, y: number, color: T.Color, mesher: Mesher) => {
  const contour: T.Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) contour.push(new T.Vector2(ring[i], ring[i + 1]));
  for (const [a, b, c] of T.ShapeUtils.triangulateShape(contour, [])) {
    const p = contour[a], q = contour[b], r = contour[c];
    mesher.tri([p.x, y, p.y], [q.x, y, q.y], [r.x, y, r.y], color, [0, 1, 0]);
  }
};

const sides = (ring: ArrayLike<number>, bottom: number, top: (k: number) => number, color: T.Color, mesher: Mesher) => {
  const n = ring.length / 2;
  for (let k = 0; k < n; k++) {
    const b = (k + 1) % n, ax = ring[k * 2], az = ring[k * 2 + 1], bx = ring[b * 2], bz = ring[b * 2 + 1];
    mesher.quad([ax, bottom, az], [bx, bottom, bz], [bx, top(b), bz], [ax, top(k), az], color, [bz - az, 0, ax - bx]);
  }
};

const PIER = [rgb(0xbdb6a8), rgb(0x8a6a48), rgb(0x7d7366), rgb(0xb5a993)], DECK = [1.5, 0.55, 2.5, 1.8];

function piers(props: Mesher) {
  for (const pier of city.piers) {
    const kind = pier[0], ring = decode(pier, 1), deck = DECK[kind] ?? 1.5, color = PIER[kind] ?? PIER[0];
    roof(ring, deck, color, props);
    sides(ring, -1.5, () => deck, color, props);
  }
  return city.piers.length;
}

function pools(land: Land, props: Mesher, water: Mesher) {
  const turquoise = rgb(0x29b8c9), stone = rgb(0xd8d2c4);
  let count = 0;
  for (const pool of city.pools) {
    const ring = decode(pool);
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const h = land.ground(ring[i], ring[i + 1]);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    if (land.isWater(ring[0], ring[1])) continue;
    roof(ring, high + 0.1, turquoise, water);
    sides(ring, low - 0.5, () => high + 0.18, stone, props);
    count++;
  }
  return count;
}

const FACADE = `
uniform float cityNight;
varying vec4 vFacade;
varying vec2 vStreet;
varying vec2 vInfo;
float facHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float facBox(vec2 p, vec2 w, vec2 lo, vec2 hi) {
  vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p));
  return a.x * a.y;
}`;

const FACADE_COLOR = `#include <color_fragment>
  float facU = vFacade.x, facV = vFacade.y, facF = vFacade.z, facTop = vFacade.w;
  float facGround = vStreet.x, facShopTop = vStreet.y, facStyle = vInfo.x, facSeed = vInfo.y;
  vec2 facW = vec2(fwidth(facU), fwidth(facV));
  float facBay = floor(facU);
  bool facShop = facV < facShopTop;
  float facLevel = facShop ? -1.0 : floor((facV - 4.2) / facF);
  float facSpan = facShop ? max(facShopTop - facGround, 1.0) : facF;
  float facY = facShop ? (facV - facGround) / facSpan : fract((facV - 4.2) / facF);
  vec2 facCell = vec2(fract(facU), facY);
  vec2 facQ = vec2(facW.x, facW.y / facSpan) * 0.8 + 1e-4;
  float facRnd = facHash(vec3(facBay, facLevel, facSeed));
  vec3 facWall = diffuseColor.rgb * (0.95 + 0.07 * facHash(vec3(floor(facU * 0.5), floor(facV * 0.25), facSeed)));
  vec3 facGlassColor = vec3(0.035, 0.045, 0.055);
  vec3 facTone = facWall;
  float facWin = 0.0, facFrame = 0.0, facMirror = 0.0;
  if (facShop) {
    facWin = facBox(facCell, facQ, vec2(0.08, 0.04), vec2(0.92, 0.68));
    float facSign = facBox(facCell, facQ, vec2(0.06, 0.74), vec2(0.94, 0.92));
    vec3 facSignColor = 0.45 + 0.4 * cos(6.2831 * (facRnd + vec3(0.0, 0.33, 0.67)));
    facTone = mix(facWall * 0.9, facSignColor * 0.55, facSign * step(0.35, facRnd));
  } else if (facStyle < 0.5) {
    facWin = facBox(facCell, facQ, vec2(0.3, 0.16), vec2(0.7, 0.84));
    facFrame = facBox(facCell, facQ, vec2(0.25, 0.1), vec2(0.75, 0.9)) - facWin;
    facTone = facWall * (1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.07 + facQ.y, facY)));
  } else if (facStyle < 1.5) {
    facWin = facBox(facCell, facQ, vec2(0.08, 0.2), vec2(0.92, 0.9));
    float facSlab = 1.0 - smoothstep(0.1, 0.1 + 2.0 * facQ.y, facY);
    float facRail = facBox(facCell, facQ, vec2(-1.0, 0.1), vec2(2.0, 0.42));
    facTone = mix(facWall, min(facWall * 1.12, vec3(1.0)), facSlab);
    facWin *= 1.0 - 0.6 * facRail;
    facFrame = facRail * 0.45;
  } else if (facStyle < 2.5) {
    float facSpandrel = 1.0 - smoothstep(0.24, 0.24 + facQ.y, facY);
    float facMullion = 1.0 - facBox(facCell, facQ, vec2(0.04, -1.0), vec2(0.96, 2.0));
    facWin = (1.0 - facSpandrel) * (1.0 - facMullion);
    facTone = mix(facWall, facWall * 0.5, facSpandrel);
    facGlassColor = vec3(0.07, 0.1, 0.12);
    facMirror = 1.0;
  } else {
    facWin = facBox(facCell, facQ, vec2(0.33, 0.2), vec2(0.67, 0.8));
    float facShutter = facBox(facCell, facQ, vec2(0.15, 0.2), vec2(0.85, 0.8)) - facWin;
    vec3 facShutterColor = fract(facSeed * 7.31) < 0.55 ? vec3(0.09, 0.2, 0.11) : vec3(0.2, 0.28, 0.32);
    if (facRnd < 0.28) {
      facTone = mix(facTone, facShutterColor, facWin + facShutter);
      facWin = 0.0;
    } else facTone = mix(facTone, facShutterColor, facShutter);
  }
  float facParapet = smoothstep(facTop - 1.25, facTop - 1.2, facV);
  facWin *= 1.0 - facParapet;
  facFrame *= 1.0 - facParapet;
  facTone = mix(facTone, facWall * 0.86, facParapet * (1.0 - smoothstep(facTop - 0.35, facTop - 0.3, facV)));
  float facFade = smoothstep(0.2, 0.5, max(facW.x, facW.y / facF));
  vec3 facColor = mix(facTone, facGlassColor, facWin);
  facColor = mix(facColor, facTone * 0.7, facFrame * (1.0 - facWin));
  vec3 facAverage = mix(facWall, facGlassColor, facStyle > 1.5 && facStyle < 2.5 ? 0.55 : 0.22);
  diffuseColor.rgb = mix(facColor, facAverage, facFade);
  float facGlass = facWin * (1.0 - facFade);`;

function facadeMaterial(night: { value: number }) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  material.onBeforeCompile = shader => {
    shader.uniforms.cityNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 facade;
        attribute vec2 street;
        attribute vec2 info;
        varying vec4 vFacade;
        varying vec2 vStreet;
        varying vec2 vInfo;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFacade = facade;
        vStreet = street;
        vInfo = info;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE}`)
      .replace('#include <color_fragment>', FACADE_COLOR)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.08, facGlass);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.45, facGlass * facMirror);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float facLit = step(facRnd, facShop ? 0.85 : 0.3) * facWin * (1.0 - 0.6 * facFade);
        vec3 facWarm = fract(facRnd * 13.7) > 0.8 ? vec3(0.8, 0.88, 1.0) : vec3(1.0, 0.7, 0.4);
        totalEmissiveRadiance += cityNight * facLit * facWarm * (facShop ? 1.5 : 0.85);`);
  };
  material.customProgramCacheKey = () => 'monaco-facade';
  return material;
}

const PALETTE = [
  [0xe9dcc0, 0xe3cfa8, 0xd9c3a0, 0xefe4cf, 0xd8c8b0, 0xe6d2b5, 0xcdb99a, 0xf1e6d2],
  [0xe8e6e0, 0xd9d6cf, 0xcfcac0, 0xe2ddd0, 0xbfc4c6, 0xd6d0c4, 0xeeeae2, 0xc9c2b4],
  [0x9aa5ad, 0xb8bcc0, 0x7d8a94, 0xa7a29a, 0x8d969c, 0xc2c6c8, 0x6f7b85, 0xaab0b3],
  [0xe7c48f, 0xe3a67b, 0xedd29a, 0xd99779, 0xf0dcb0, 0xe6b38a, 0xcf8f6a, 0xf2e2bf],
].map(row => row.map(rgb));
const BAY = [3, 4, 1.6, 3.2], FLOOR = [3.6, 3.1, 3.4, 3];
const ROOF = [rgb(0x5d6266), rgb(0x8a8a86), rgb(0x6e7478), rgb(0xa8583a), rgb(0x9b9690)], HOUSING = rgb(0xc9c5bc);

class Walls {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly facade: number[] = [];
  readonly street: number[] = [];
  readonly info: number[] = [];
  readonly index: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, nz: number, c: T.Color, u: number, v: number, f: readonly number[]) {
    this.position.push(x, y, z);
    this.normal.push(nx, 0, nz);
    this.color.push(c.r, c.g, c.b);
    this.facade.push(u, v, f[0], f[1]);
    this.street.push(f[2], f[3]);
    this.info.push(f[4], f[5]);
    return this.position.length / 3 - 1;
  }

  geometry() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('facade', new T.Float32BufferAttribute(this.facade, 4));
    geometry.setAttribute('street', new T.Float32BufferAttribute(this.street, 2));
    geometry.setAttribute('info', new T.Float32BufferAttribute(this.info, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

export function blocked(ring: ArrayLike<number>, zones: readonly KeepOut[]) {
  const n = ring.length / 2;
  for (const zone of zones) {
    const c = Math.cos(zone.h), s = Math.sin(zone.h);
    for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = zone.x + c * a * zone.halfLat + s * b * zone.halfAlong, z = zone.z - s * a * zone.halfLat + c * b * zone.halfAlong;
      if (inside(ring, x, z)) return true;
    }
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n, ax = ring[k * 2], az = ring[k * 2 + 1], bx = ring[m * 2], bz = ring[m * 2 + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let i = 0; i <= steps; i++) if (keepOutDistance(zone, ax + (bx - ax) * i / steps, az + (bz - az) * i / steps) === 0) return true;
    }
  }
  return false;
}

const area = (ring: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  return sum / 2;
};

function housing(ring: ArrayLike<number>, y: number, seed: number, mesher: Mesher) {
  let cx = 0, cz = 0;
  for (let i = 0; i < ring.length; i += 2) {
    cx += ring[i];
    cz += ring[i + 1];
  }
  cx /= ring.length / 2;
  cz /= ring.length / 2;
  const size = Math.min(4.5, Math.sqrt(area(ring)) * 0.18), half = size / 2, top = y + 2.2 + seed * 1.2;
  for (const [dx, dz] of [[-half, -half], [half, -half], [half, half], [-half, half]]) if (!inside(ring, cx + dx, cz + dz)) return;
  const box: [number, number][] = [[cx - half, cz - half], [cx + half, cz - half], [cx + half, cz + half], [cx - half, cz + half]];
  roof(box.flat(), top, HOUSING, mesher);
  sides(box.flat(), y, () => top, HOUSING, mesher);
}

function buildings(land: Land, zones: readonly KeepOut[], group: T.Group, night: { value: number }) {
  const lifts = new Map<number, number>();
  for (let i = 0; i + 2 < city.lifts.length; i += 3) lifts.set(city.lifts[i] * 4096 + city.lifts[i + 1], city.lifts[i + 2] / 10);
  const tiles = new Map<number, { walls: Walls; roofs: Mesher }>();
  const tint = new T.Color(), roofTint = new T.Color();
  let count = 0;
  city.buildings.forEach((building, index) => {
    const height = building[0] / 10, style = building[1] >> 3, ring = decode(building, 2), n = ring.length / 2;
    if (n < 3 || blocked(ring, zones)) return;
    const ground = new Float64Array(n), base = new Float64Array(n);
    let low = Infinity, high = -Infinity, lifted = -Infinity, cx = 0, cz = 0;
    for (let k = 0; k < n; k++) {
      ground[k] = land.ground(ring[k * 2], ring[k * 2 + 1]);
      low = Math.min(low, ground[k]);
      high = Math.max(high, ground[k]);
      base[k] = lifts.get(index * 4096 + k) ?? NaN;
      if (!Number.isNaN(base[k])) lifted = Math.max(lifted, base[k]);
      cx += ring[k * 2] / n;
      cz += ring[k * 2 + 1] / n;
    }
    for (let k = 0; k < n; k++) if (Number.isNaN(base[k])) base[k] = low - 0.8;
    const top = Math.max(low + height, high + 2.5, lifted + 3), topV = top - low;
    const floor = FLOOR[style] * (0.94 + 0.12 * hash(index * 1.7)), bay = BAY[style], seed = hash(index * 0.37) * 97;
    tint.copy(PALETTE[style][building[1] & 7]).multiplyScalar(0.95 + 0.08 * hash(index * 2.9));
    const key = Math.floor((cx + 2000) / 250) * 64 + Math.floor((cz + 2000) / 250);
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, tile = { walls: new Walls(), roofs: new Mesher() });
    const walls = tile.walls;
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n, ax = ring[k * 2], az = ring[k * 2 + 1], bx = ring[m * 2], bz = ring[m * 2 + 1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.05) continue;
      const nx = (bz - az) / length, nz = -(bx - ax) / length;
      const bays = length < 2.4 ? 0 : Math.max(1, Math.round(length / bay));
      const groundV = Math.min(Math.max(base[k], ground[k]), Math.max(base[m], ground[m])) - low;
      const shopTop = 4.2 + floor * Math.max(0, Math.ceil((groundV + 3.4 - 4.2) / floor));
      const f = [floor, topV, groundV, shopTop, style, seed];
      const a0 = walls.vertex(ax, base[k], az, nx, nz, tint, 0, base[k] - low, f);
      const a1 = walls.vertex(ax, top, az, nx, nz, tint, 0, topV, f);
      const b0 = walls.vertex(bx, base[m], bz, nx, nz, tint, bays, base[m] - low, f);
      const b1 = walls.vertex(bx, top, bz, nx, nz, tint, bays, topV, f);
      walls.index.push(a0, a1, b1, a0, b1, b0);
    }
    roofTint.copy(style === 3 ? ROOF[height < 16 ? 3 : 4] : ROOF[style]).multiplyScalar(0.9 + 0.18 * hash(index * 5.3));
    roof(ring, top, roofTint, tile.roofs);
    if (height > 11 && (style !== 3 || height >= 16) && area(ring) > 120) housing(ring, top, hash(index * 7.1), tile.roofs);
    count++;
  });
  const material = facadeMaterial(night), roofs = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  for (const tile of tiles.values()) {
    for (const mesh of [new T.Mesh(tile.walls.geometry(), material), new T.Mesh(tile.roofs.geometry(), roofs)]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return count;
}

const CONCRETE = rgb(0xa9a294), SOFFIT = rgb(0x4f4d4a), LAMP = rgb(0xffdf9c);
const PROFILE = [[-6.2, 0], [-6.2, 3.8], [-5.2, 4.9], [-3.6, 5.7], [0, 6.1], [3.6, 5.7], [5.2, 4.9], [6.2, 3.8], [6.2, 0]];

function underpasses(track: Track, props: Mesher, soffit: Mesher, lamps: Mesher) {
  const p = { x: 0, y: 0, z: 0, h: 0 }, q = { x: 0, y: 0, z: 0, h: 0 };
  const at = (s: number, lateral: number, y: number): V3 => {
    track.point(s, lateral, p);
    return [p.x, p.y + y, p.z];
  };
  for (let i = 0; i + 1 < city.underpasses.length; i += 2) {
    const s0 = city.underpasses[i] / 10 - 0.5, s1 = city.underpasses[i + 1] / 10 + 0.5;
    for (let s = s0 + 2.5; s < s1 - 1.5; s += 5)
      lamps.quad(at(s - 0.6, -0.3, 6.74), at(s + 0.6, -0.3, 6.74), at(s + 0.6, 0.3, 6.74), at(s - 0.6, 0.3, 6.74), LAMP, [0, -1, 0]);
    const steps = Math.ceil(s1 - s0);
    for (let k = 0; k < steps; k++) {
      const a = s0 + (s1 - s0) * k / steps, b = s0 + (s1 - s0) * (k + 1) / steps;
      for (const side of [-1, 1]) {
        track.point(a, side * (track.railAt(a) + 1.2), p);
        track.point(b, side * (track.railAt(b) + 1.2), q);
        const inward: V3 = [-side * Math.cos(p.h), 0, side * Math.sin(p.h)];
        props.quad([p.x, p.y - 0.5, p.z], [q.x, q.y - 0.5, q.z], [q.x, q.y + 6.8, q.z], [p.x, p.y + 6.8, p.z], CONCRETE, inward);
      }
      const l0 = track.railAt(a) + 1.2, l1 = track.railAt(b) + 1.2;
      const a0 = track.point(a, -l0, { x: 0, y: 0, z: 0, h: 0 }), a1 = track.point(a, l0, { x: 0, y: 0, z: 0, h: 0 });
      const b0 = track.point(b, -l1, { x: 0, y: 0, z: 0, h: 0 }), b1 = track.point(b, l1, { x: 0, y: 0, z: 0, h: 0 });
      soffit.quad([a0.x, a0.y + 6.8, a0.z], [b0.x, b0.y + 6.8, b0.z], [b1.x, b1.y + 6.8, b1.z], [a1.x, a1.y + 6.8, a1.z], SOFFIT, [0, -1, 0]);
    }
  }
}

function portals(track: Track, props: Mesher, group: T.Group) {
  if (!track.tunnel) return undefined;
  const { start, end } = track.tunnel, p = { x: 0, y: 0, z: 0, h: 0 }, q = { x: 0, y: 0, z: 0, h: 0 };
  for (const [s0, s1] of [[start, start + 10], [end - 10, end]]) {
    for (let k = 0; k < 10; k++) {
      const a = s0 + (s1 - s0) * k / 10, b = s0 + (s1 - s0) * (k + 1) / 10;
      for (const side of [-1, 1]) {
        track.point(a, side * 9, p);
        track.point(b, side * 9, q);
        const out: V3 = [side * Math.cos(p.h), 0, -side * Math.sin(p.h)];
        props.quad([p.x, p.y - 1, p.z], [q.x, q.y - 1, q.z], [q.x, q.y + 7, q.z], [p.x, p.y + 7, p.z], CONCRETE, out);
      }
      const a0 = track.point(a, -9, { x: 0, y: 0, z: 0, h: 0 }), a1 = track.point(a, 9, { x: 0, y: 0, z: 0, h: 0 });
      const b0 = track.point(b, -9, { x: 0, y: 0, z: 0, h: 0 }), b1 = track.point(b, 9, { x: 0, y: 0, z: 0, h: 0 });
      props.quad([a0.x, a0.y + 7, a0.z], [b0.x, b0.y + 7, b0.z], [b1.x, b1.y + 7, b1.z], [a1.x, a1.y + 7, a1.z], CONCRETE, [0, 1, 0]);
    }
  }
  const shape = new T.Shape([new T.Vector2(-12, -1), new T.Vector2(12, -1), new T.Vector2(12, 7.6), new T.Vector2(-12, 7.6)]);
  shape.holes.push(new T.Path(PROFILE.map(([x, y]) => new T.Vector2(x, y > 0 ? y : -0.5))));
  const geometry = new T.ShapeGeometry(shape), material = new T.MeshStandardMaterial({ color: 0xa9a294, roughness: 0.9, side: T.DoubleSide });
  for (const s of [start, end]) {
    track.point(s, 0, p);
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = p.h;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { geometry, material };
}

function absorb(source: T.BufferGeometry, color: T.Color, mesher: Mesher, matrix?: T.Matrix4) {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  if (matrix) geometry.applyMatrix4(matrix);
  const p = geometry.getAttribute('position');
  for (let i = 0; i + 2 < p.count; i += 3)
    mesher.tri([p.getX(i), p.getY(i), p.getZ(i)], [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)], [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)], color);
  geometry.dispose();
  source.dispose();
}

function block(mesher: Mesher, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: T.Color) {
  absorb(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, mesher, new T.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
}

function hull(mesher: Mesher, outline: number[][], deck: number, color: T.Color, deckColor: T.Color) {
  const ring = [...outline, ...outline.slice(0, -1).reverse().map(([x, z]) => [-x, z])];
  const top = ring.flat(), keel = ring.map(([x, z]) => [x * 0.82, z * 0.97]).flat();
  roof(top, deck, deckColor, mesher);
  const n = ring.length;
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n;
    mesher.quad([keel[k * 2], -0.03, keel[k * 2 + 1]], [keel[m * 2], -0.03, keel[m * 2 + 1]], [top[m * 2], deck, top[m * 2 + 1]], [top[k * 2], deck, top[k * 2 + 1]], color,
      [top[m * 2 + 1] - top[k * 2 + 1], 0, top[k * 2] - top[m * 2]]);
  }
}

function boatModels() {
  const white = rgb(0xf4f3ef), teak = rgb(0xb08a5a), glass = rgb(0x1b2630), steel = rgb(0xd8d8d8);
  const motor = new Mesher(), yacht = new Mesher(), sail = new Mesher();
  hull(motor, [[0.125, -0.5], [0.135, -0.15], [0.13, 0.15], [0.09, 0.35], [0, 0.5]], 0.075, white, teak);
  block(motor, -0.085, 0.085, 0.075, 0.13, -0.16, 0.14, glass);
  block(motor, -0.095, 0.095, 0.13, 0.142, -0.2, 0.15, white);
  hull(yacht, [[0.085, -0.5], [0.1, -0.3], [0.1, 0.1], [0.07, 0.32], [0, 0.5]], 0.06, white, white);
  block(yacht, -0.088, 0.088, 0.06, 0.092, -0.38, 0.22, glass);
  block(yacht, -0.094, 0.094, 0.092, 0.1, -0.4, 0.24, white);
  block(yacht, -0.072, 0.072, 0.1, 0.128, -0.3, 0.12, glass);
  block(yacht, -0.078, 0.078, 0.128, 0.135, -0.32, 0.14, white);
  block(yacht, -0.05, 0.05, 0.135, 0.158, -0.18, 0.02, glass);
  block(yacht, -0.056, 0.056, 0.158, 0.164, -0.2, 0.04, white);
  hull(sail, [[0.1, -0.5], [0.14, -0.15], [0.13, 0.15], [0.08, 0.36], [0, 0.5]], 0.05, white, teak);
  block(sail, -0.07, 0.07, 0.05, 0.085, -0.2, 0.05, white);
  block(sail, -0.006, 0.006, 0.05, 1.3, 0.094, 0.106, steel);
  return [motor, yacht, sail].map(mesher => mesher.geometry());
}

function boats(group: T.Group, time: { value: number }) {
  const geometries = boatModels(), material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
  material.onBeforeCompile = shader => {
    shader.uniforms.cityTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float cityTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float boatPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
        transformed.y += (sin(cityTime * 1.1 + boatPhase) * 0.05 + sin(cityTime * 0.7 + boatPhase * 1.7) * 0.03) / length(instanceMatrix[0].xyz);
        #endif`);
  };
  material.customProgramCacheKey = () => 'monaco-boat';
  const list = city.boats, counts = [0, 0, 0];
  for (let i = 4; i < list.length; i += 5) counts[list[i]]++;
  const meshes = geometries.map((geometry, type) => new T.InstancedMesh(geometry, material, Math.max(1, counts[type])));
  const used = [0, 0, 0], matrix = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), c = new T.Color();
  for (let i = 0; i + 4 < list.length; i += 5) {
    const type = list[i + 4], length = list[i + 3] / 10, heading = list[i + 2] / 100, mesh = meshes[type];
    matrix.compose(new T.Vector3(list[i] / 10, 0, list[i + 1] / 10), q.setFromAxisAngle(up, heading), new T.Vector3(length, length, length));
    mesh.setMatrixAt(used[type], matrix);
    const shade = hash(i * 0.91);
    c.setRGB(1, 1, 1).multiplyScalar(0.86 + 0.14 * shade);
    if (type !== 1 && shade < 0.12) c.setRGB(0.32, 0.38, 0.52);
    mesh.setColorAt(used[type]++, c);
  }
  meshes.forEach((mesh, type) => {
    mesh.count = used[type];
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  return used[0] + used[1] + used[2];
}

function treeModels() {
  const palm = new Mesher(), broad = new Mesher(), pine = new Mesher();
  const bark = rgb(0x7d6b55), frond = rgb(0x557f2e), leaf = rgb(0x3f6a2a), needle = rgb(0x2f5124);
  absorb(new T.CylinderGeometry(0.16, 0.22, 7.6, 6), bark, palm, new T.Matrix4().makeTranslation(0, 3.8, 0));
  for (let k = 0; k < 9; k++) {
    const a = k / 9 * Math.PI * 2 + (k % 2) * 0.2, c = Math.cos(a), s = Math.sin(a), r = 3.1 + (k % 3) * 0.3;
    const tip: V3 = [c * r, 6.2 - (k % 2) * 0.5, s * r], mid: V3 = [c * r * 0.5, 7.75, s * r * 0.5];
    palm.quad([0, 7.5, 0], [mid[0] - s * 0.5, mid[1], mid[2] + c * 0.5], tip, [mid[0] + s * 0.5, mid[1], mid[2] - c * 0.5], frond, [0, 1, 0]);
  }
  absorb(new T.CylinderGeometry(0.18, 0.26, 3.4, 6), bark, broad, new T.Matrix4().makeTranslation(0, 1.7, 0));
  absorb(new T.IcosahedronGeometry(2.6, 1), leaf, broad, new T.Matrix4().compose(new T.Vector3(0, 5.1, 0), new T.Quaternion(), new T.Vector3(1, 0.85, 1)));
  absorb(new T.CylinderGeometry(0.2, 0.3, 6.6, 6), bark, pine, new T.Matrix4().makeTranslation(0, 3.3, 0));
  absorb(new T.IcosahedronGeometry(3.4, 1), needle, pine, new T.Matrix4().compose(new T.Vector3(0, 7.1, 0), new T.Quaternion(), new T.Vector3(1, 0.36, 1)));
  return [palm, broad, pine].map(mesher => mesher.geometry());
}

function trees(land: Land, zones: readonly KeepOut[], group: T.Group) {
  const geometries = treeModels(), material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: T.DoubleSide });
  const tiles = new Map<number, number[]>(), list = city.trees;
  for (let i = 0; i + 2 < list.length; i += 3) {
    const x = list[i] / 10, z = list[i + 1] / 10;
    if (zones.some(zone => keepOutDistance(zone, x, z) < 1.5)) continue;
    const key = (Math.floor((x + 2000) / 500) * 64 + Math.floor((z + 2000) / 500)) * 4 + list[i + 2];
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, tile = []);
    tile.push(i);
  }
  const matrix = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
  let count = 0;
  for (const [key, items] of tiles) {
    const mesh = new T.InstancedMesh(geometries[key % 4], material, items.length);
    items.forEach((i, n) => {
      const x = list[i] / 10, z = list[i + 1] / 10, scale = 0.8 + 0.45 * hash(i * 1.37);
      matrix.compose(new T.Vector3(x, land.ground(x, z) - 0.1, z), q.setFromAxisAngle(up, hash(i * 0.53) * Math.PI * 2), new T.Vector3(scale, scale, scale));
      mesh.setMatrixAt(n, matrix);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    count += items.length;
  }
  return { count, geometries, material };
}

const WALK = rgb(0x948e83), KERB = rgb(0x6f6c66);

function roadside(land: Land, walk: Mesher, apron: Mesher) {
  const track = land.track, tunnel = track.tunnel, n = track.nodes.length, white = rgb(0xffffff);
  const point = (s: number, lateral: number) => track.point(s, lateral, { x: 0, y: 0, z: 0, h: 0 });
  for (const side of [-1, 1]) {
    let last: { a: V3; b: V3; c: V3; k: V3; out: V3; up: V3 } | undefined;
    for (let i = 0; i <= n; i++) {
      const node = track.node(i), s = i * track.step;
      if (tunnel && s > tunnel.start - 0.5 && s < tunnel.end + 0.5) {
        last = undefined;
        continue;
      }
      const rail = node.rail, inner = side * node.curvature > 0 ? 0.85 / Math.abs(node.curvature) : Infinity;
      const water = land.waterDistance(s, side, rail + 0.5, rail + 7.5);
      const l0 = rail + 0.15;
      const l1 = Math.max(l0 + 0.3, Math.min(rail + 2.75, water - 0.3, inner));
      const l2 = Math.max(l1 + 0.2, Math.min(rail + 6.5, water - 0.25, inner));
      const road = point(s, 0).y, p0 = point(s, side * l0), p1 = point(s, side * l1), p2 = point(s, side * l2);
      const outer = Number.isFinite(water) && l2 < rail + 6.5 ? road + 0.15 : land.ground(p2.x, p2.z) + 0.05;
      const out: V3 = [side * Math.cos(p0.h), 0, -side * Math.sin(p0.h)];
      const now = {
        a: [p0.x, road + 0.15, p0.z] as V3, b: [p1.x, road + 0.15, p1.z] as V3, c: [p2.x, outer, p2.z] as V3,
        k: [p0.x, road - 0.3, p0.z] as V3, out, up: [0, 1, 0] as V3,
      };
      if (last) {
        walk.quad(last.k, now.k, now.a, last.a, KERB, [-out[0], 0, -out[2]]);
        walk.quad(last.a, now.a, now.b, last.b, WALK, now.up);
        apron.quad(last.b, now.b, now.c, last.c, white, now.up);
        apron.quad(last.c, now.c, [now.c[0], now.c[1] - 0.8, now.c[2]], [last.c[0], last.c[1] - 0.8, last.c[2]], white, out);
      }
      last = now;
    }
  }
}

export function monacoCity(track: Track, group: T.Group, keepOut: readonly KeepOut[]): MonacoCity {
  const land = new Land(track, keepOut), night = { value: 0 }, time = { value: 0 };
  const scenery = new T.Group();
  scenery.name = 'monaco-city';
  group.add(scenery);
  const mask = cityMask(land), ground = groundMaterial(mask, false), solid = groundMaterial(mask, true);
  terrain(land, ground, scenery);
  hinterland(scenery);
  const waves = sea(scenery);
  const props = new Mesher(), pool = new Mesher(), walk = new Mesher(), apron = new Mesher();
  const soffit = new Mesher(), lamps = new Mesher();
  quays(land, props);
  const pierCount = piers(props), poolCount = pools(land, props, pool);
  underpasses(track, props, soffit, lamps);
  portals(track, props, scenery);
  const buildingCount = buildings(land, keepOut, scenery, night);
  const boatCount = boats(scenery, time);
  const treeCount = trees(land, keepOut, scenery).count;
  roadside(land, walk, apron);
  const meshes = [
    new T.Mesh(props.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })),
    new T.Mesh(pool.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.08 })),
    new T.Mesh(walk.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
    new T.Mesh(apron.geometry(), solid),
  ];
  for (const mesh of meshes) {
    mesh.castShadow = mesh.geometry.getAttribute('position').count > 0 && mesh !== meshes[3];
    mesh.receiveShadow = true;
    scenery.add(mesh);
  }
  // Underpass ceilings take the sky term so the brown ground bounce does not tint the concrete.
  const ceiling = soffit.geometry(), normals = ceiling.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  const shade = new T.Mesh(ceiling, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  shade.receiveShadow = true;
  scenery.add(shade, new T.Mesh(lamps.geometry(), new T.MeshBasicMaterial({ vertexColors: true })));
  return {
    update(seconds: number) {
      time.value = seconds;
      waves.offset.set(seconds * 0.011, seconds * 0.007);
    },
    night(on: boolean) {
      night.value = on ? 1 : 0;
    },
    dispose() {
      mask.dispose();
      waves.dispose();
      scenery.traverse(object => {
        if (!(object instanceof T.Mesh)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
      });
    },
    ground: (x: number, z: number) => land.ground(x, z),
    isWater: (x: number, z: number) => land.isWater(x, z),
    waterDistance: (s: number, side: number, from: number, to: number) => land.waterDistance(s, side, from, to),
    counts: { buildings: buildingCount, boats: boatCount, trees: treeCount, piers: pierCount, pools: poolCount },
  };
}

/** True where the Monaco circuit runs under the tunnel roof or a building, optionally widened by `margin` metres. */
export function covered(track: Track, s: number, margin = 0) {
  if (track.id !== 'monaco') return false;
  const t = track.tunnel, u = city.underpasses, at = (s % track.length + track.length) % track.length;
  if (t && at > t.start - margin && at < t.end + margin) return true;
  for (let k = 0; k + 1 < u.length; k += 2) if (at > u[k] / 10 - margin && at < u[k + 1] / 10 + margin) return true;
  return false;
}
