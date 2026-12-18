import { angle, clamp, lerp, mod } from '../core/math.ts';

export const layouts = {
  ridge: {
    name: 'Ridge Circuit',
    knots: [
      [-113, 1, -130], [-76, 0, -157], [24, 0, -161], [148, 3, -159],
      [201, 8, -122], [187, 14, -58], [149, 18, -22], [167, 19, 13],
      [201, 17, 47], [175, 13, 106], [98, 8, 131], [42, 4, 117],
      [-5, 1, 150], [-110, 0, 159], [-175, 4, 115], [-178, 8, 39],
      [-131, 9, -6], [-149, 6, -61], [-133, 3, -102],
    ],
  },
  pine: {
    name: 'Pine Loop',
    knots: [
      [-188, 1, -37], [-164, 1, -140], [-70, 1, -145], [65, 1, -146],
      [127, 2, -122], [143, 5, -60], [112, 8, -17], [62, 9, 13],
      [50, 10, 49], [70, 11, 71], [108, 12, 80], [132, 12, 105], [129, 12, 134], [95, 10, 157],
      [7, 6, 168], [-54, 4, 126], [-109, 3, 111], [-167, 2, 89], [-175, 1, 39],
    ],
  },
  summit: {
    name: 'Summit Run',
    knots: [
      [-218, 3, -47], [-196, 2, -151], [-67, 2, -173], [115, 2, -175],
      [199, 5, -134], [221, 12, -48], [209, 20, 45], [168, 26, 118],
      [100, 28, 165], [-36, 23, 176], [-169, 12, 138], [-220, 6, 62],
    ],
  },
} as const;
export type TrackId = keyof typeof layouts;
export const trackIds = ['ridge', 'pine', 'summit'] as const satisfies readonly TrackId[];
export const isTrack = (value: unknown): value is TrackId => trackIds.some(id => id === value);
export const gridSlot = (id: number, count: number) => ({
  s: -7 - Math.floor(id / 2) * 7.6, lateral: count === 1 ? 0 : id % 2 === 0 ? -3.2 : 3.2,
});
const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

export interface Waypoint {
  x: number; y: number; z: number; h: number; s: number;
  curvature: number; speed: number; ideal: number; braking: boolean; passing: boolean;
}
export interface Projection { s: number; lateral: number; index: number; y: number }
export class Track {
  readonly id: TrackId;
  readonly width = 8.5;
  readonly barrier = 16;
  readonly nodes: Waypoint[] = [];
  readonly length: number;
  readonly step: number;

  constructor(id: TrackId = 'ridge') {
    this.id = id;
    const { knots } = layouts[id];
    const raw: { x: number; y: number; z: number; s: number }[] = [];
    let s = 0;
    for (let i = 0; i <= knots.length * 64; i++) {
      // Start on the long straight, leaving room behind timing for all four grid rows.
      const j = 2 + Math.floor(i / 64), t = (i % 64) / 64;
      const [a, b, c, d] = [-1, 0, 1, 2].map(k => knots[mod(j + k, knots.length)]);
      const x = cubic(a[0], b[0], c[0], d[0], t);
      const y = cubic(a[1], b[1], c[1], d[1], t);
      const z = cubic(a[2], b[2], c[2], d[2], t);
      const prev = raw.at(-1);
      if (prev) s += Math.hypot(x - prev.x, z - prev.z);
      raw.push({ x, y, z, s });
    }
    this.length = s;
    const n = Math.ceil(s / 2);
    this.step = s / n;
    for (let i = 0, j = 0; i < n; i++) {
      const distance = i * this.step;
      while (raw[j + 1].s < distance) j++;
      const a = raw[j], b = raw[j + 1], t = (distance - a.s) / (b.s - a.s);
      this.nodes.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
        s: distance, h: 0, curvature: 0, speed: 0, ideal: 0, braking: false, passing: true });
    }
    for (let i = 0; i < n; i++) {
      const a = this.node(i - 1), b = this.node(i + 1);
      this.nodes[i].h = Math.atan2(b.x - a.x, b.z - a.z);
    }
    for (let i = 0; i < n; i++) {
      const p = this.nodes[i];
      p.curvature = angle(this.node(i + 3).h - this.node(i - 3).h) / (6 * this.step);
      p.speed = clamp(Math.sqrt(8.7 / Math.max(0.001, Math.abs(p.curvature))), 9, 59);
      p.ideal = clamp(this.node(i + 4).curvature * 57, -1.5, 1.5);
      p.passing = Math.abs(p.curvature) < 0.022;
    }
    for (let i = 2 * n - 1; i >= 0; i--) {
      const p = this.node(i), next = this.node(i + 1);
      const limit = Math.sqrt(next.speed ** 2 + 2 * 8.2 * this.step);
      if (limit < p.speed) { p.speed = limit; p.braking = true; }
    }
  }

  node(index: number) { return this.nodes[mod(index, this.nodes.length)]; }
  at(s: number) { return this.node(Math.floor(mod(s, this.length) / this.step)); }
  get name() { return layouts[this.id].name; }
  surfaceAt(lateral: number) {
    const distance = Math.abs(lateral);
    return distance <= this.width + 0.6 ? 'asphalt' : distance <= this.width + 4.1 ? 'gravel' : 'grass';
  }

  point(s: number, lateral: number, out: { x: number; y: number; z: number; h: number }) {
    const f = mod(s, this.length) / this.step;
    const a = this.node(Math.floor(f)), b = this.node(Math.floor(f) + 1), t = f % 1;
    out.h = a.h + angle(b.h - a.h) * t;
    out.x = lerp(a.x, b.x, t) + Math.cos(out.h) * lateral;
    out.z = lerp(a.z, b.z, t) - Math.sin(out.h) * lateral;
    out.y = lerp(a.y, b.y, t);
    return out;
  }

  project(x: number, z: number, hint: number, out: Projection) {
    let best = Infinity;
    for (let j = hint - 7; j <= hint + 7; j++) {
      const a = this.node(j), b = this.node(j + 1);
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const ex = x - a.x - t * dx, ez = z - a.z - t * dz, d = ex * ex + ez * ez;
      if (d >= best) continue;
      best = d;
      out.index = mod(j, this.nodes.length);
      out.s = mod(a.s + t * this.step, this.length);
      out.lateral = (ex * dz - ez * dx) / Math.hypot(dx, dz);
      out.y = lerp(a.y, b.y, t);
    }
  }
}
