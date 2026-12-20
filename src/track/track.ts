import { angle, clamp, lerp, mod } from '../core/math.ts';
import survey from './nordschleife.json' with { type: 'json' };
import monacoSurvey from './monaco.json' with { type: 'json' };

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
  nordschleife: {
    name: 'Nürburgring Nordschleife',
  },
  monaco: {
    name: 'Monaco · Streets of Monte Carlo',
  },
} as const;
export type TrackId = keyof typeof layouts;
export const trackIds = ['ridge', 'pine', 'summit', 'nordschleife', 'monaco'] as const satisfies readonly TrackId[];
export const isTrack = (value: unknown): value is TrackId => trackIds.some(id => id === value);
export const trackVersion = (id: TrackId) => id === 'nordschleife' ? survey.revision : id === 'monaco' ? monacoSurvey.revision : '1';
export const gridSlot = (id: number, count: number, track?: Track) => ({
  s: -7 - Math.floor(id / 2) * 7.6,
  lateral: count === 1 ? 0 : (id % 2 === 0 ? -1 : 1) *
    (track?.id === 'nordschleife' ? 2.15 : track?.id === 'monaco' ? 1.55 : 3.2),
});
const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

export interface Waypoint {
  x: number; y: number; z: number; h: number; s: number;
  width: number; rail: number; bank: number; bowl: number; grade: number; dip: number;
  curvature: number; speed: number; ideal: number; braking: boolean; passing: boolean;
}
export interface Projection { s: number; lateral: number; index: number; y: number }
export const concrete = { outer: -1.25, inner: 3.5 };
export const elevation = (p: Waypoint, lateral: number) => p.y + p.bank * clamp(lateral, -p.width, p.width)
  - p.bowl * clamp(lateral, concrete.outer, concrete.inner);

function banking(s: number, entry: number, exit: number) {
  const t = clamp(Math.min(s - entry, exit - s) / 22, 0, 1);
  return t * t * (3 - 2 * t);
}

function surveyedNode(s: number) {
  const f = s / survey.step, i = Math.floor(f);
  const [a, b, c, d] = [-1, 0, 1, 2].map(k => survey.samples[mod(i + k, survey.samples.length)]);
  const sample = (column: number) => cubic(a[column], b[column], c[column], d[column], f - i);
  const width = sample(3) / 200;
  const bowl = 0.47 * banking(s, 11960, 12124) + 0.23 * banking(s, 16900, 17016);
  return { x: sample(0) / 1000, y: sample(1) / 1000, z: sample(2) / 1000,
    width, rail: width + 4.6, bank: sample(4) / 1000, bowl };
}

function monacoNode(s: number) {
  const f = s / monacoSurvey.step, i = Math.floor(f);
  const [a, b, c, d] = [-1, 0, 1, 2].map(k => monacoSurvey.samples[mod(i + k, monacoSurvey.samples.length)]);
  const sample = (column: number) => cubic(a[column], b[column], c[column], d[column], f - i);
  const width = sample(3) / 100;
  return { x: sample(0) / 1000, y: sample(1) / 1000, z: sample(2) / 1000,
    width, rail: width + 1.35, bank: 0, bowl: 0 };
}

function arcadeLine(id: Exclude<TrackId, 'nordschleife' | 'monaco'>) {
  const { knots } = layouts[id];
  const raw: { x: number; y: number; z: number; s: number }[] = [];
  let s = 0;
  for (let i = 0; i <= knots.length * 64; i++) {
    // Start on the long straight, leaving room behind timing for the grid.
    const j = 2 + Math.floor(i / 64), t = (i % 64) / 64;
    const [a, b, c, d] = [-1, 0, 1, 2].map(k => knots[mod(j + k, knots.length)]);
    const x = cubic(a[0], b[0], c[0], d[0], t);
    const y = cubic(a[1], b[1], c[1], d[1], t);
    const z = cubic(a[2], b[2], c[2], d[2], t);
    const prev = raw.at(-1);
    if (prev) s += Math.hypot(x - prev.x, z - prev.z);
    raw.push({ x, y, z, s });
  }
  return raw;
}

export class Track {
  readonly id: TrackId;
  readonly sections: readonly { name: string; s: number }[];
  readonly bridges: readonly number[];
  readonly nodes: Waypoint[] = [];
  readonly length: number;
  readonly step: number;
  readonly checkpoints: number;
  readonly tunnel: { start: number; end: number } | undefined;

  constructor(id: TrackId = 'ridge') {
    this.id = id;
    this.sections = id === 'nordschleife' ? survey.sections : id === 'monaco' ? monacoSurvey.sections : [];
    this.bridges = id === 'nordschleife' ? survey.bridges : [];
    this.tunnel = id === 'monaco' ? { start: monacoSurvey.tunnel[0], end: monacoSurvey.tunnel[1] } : undefined;
    const raw = id === 'nordschleife' || id === 'monaco' ? undefined : arcadeLine(id);
    this.length = raw ? raw[raw.length - 1].s : id === 'nordschleife' ? survey.length : monacoSurvey.length;
    const n = Math.ceil(this.length / 2);
    this.step = this.length / n;
    this.checkpoints = Math.ceil(this.length / 9);
    for (let i = 0, j = 0; i < n; i++) {
      const s = i * this.step;
      let position;
      if (raw) {
        while (raw[j + 1].s < s) j++;
        const a = raw[j], b = raw[j + 1], t = (s - a.s) / (b.s - a.s);
        position = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
          width: 8.5, rail: 16, bank: 0, bowl: 0 };
      } else position = id === 'nordschleife' ? surveyedNode(s) : monacoNode(s);
      this.nodes.push({ ...position, s, h: 0, grade: 0, dip: 0, curvature: 0, speed: 0, ideal: 0, braking: false, passing: true });
    }
    for (let i = 0; i < n; i++) {
      const a = this.node(i - 1), b = this.node(i + 1), p = this.nodes[i];
      p.h = Math.atan2(b.x - a.x, b.z - a.z);
      if (!raw) {
        p.grade = (b.y - a.y) / (2 * this.step);
        p.dip = (this.node(i + 2).y + this.node(i - 2).y - 2 * p.y) / (2 * this.step) ** 2;
      }
    }
    for (let i = 0; i < n; i++) {
      const p = this.nodes[i];
      p.curvature = angle(this.node(i + 3).h - this.node(i - 3).h) / (6 * this.step);
      p.speed = clamp(Math.sqrt(8.7 / Math.max(0.001, Math.abs(p.curvature))), 9, 59);
      p.ideal = clamp(this.node(i + 4).curvature * 57, -1.5, 1.5);
      p.passing = Math.abs(p.curvature) < 0.022;
    }
    if (!raw) for (let i = 0; i < n; i++) {
      const p = this.nodes[i], bend = Math.abs(p.curvature);
      const support = (p.bowl - p.bank) * Math.sign(p.curvature);
      const lateral = 8.3 + 7 * support;
      const crest = Math.max(0, -p.dip);
      p.speed = clamp(Math.sqrt(lateral / Math.max(0.001, bend + 0.65 * crest)), 9, 68);
      p.passing = bend < 0.009 && crest < 0.0015 && !p.bowl;
      const entry = this.node(i + 18).curvature, exit = this.node(i - 18).curvature;
      p.ideal = clamp(65 * p.curvature - 29 * (entry + exit) + 2.5 * p.bowl, -1.45, 1.45);
    }
    for (let i = 2 * n - 1; i >= 0; i--) {
      const p = this.node(i), next = this.node(i + 1);
      const limit = Math.sqrt(next.speed ** 2 + 2 * (8.2 + 9.81 * p.grade) * this.step);
      if (limit < p.speed) { p.speed = limit; p.braking = true; }
      if (!raw && p.braking) p.passing = false;
    }
  }

  node(index: number) { return this.nodes[mod(index, this.nodes.length)]; }
  at(s: number) { return this.node(Math.floor(mod(s, this.length) / this.step)); }
  get name() { return layouts[this.id].name; }
  get width() { return this.nodes[0].width; }
  get barrier() { return this.nodes[0].rail; }
  sectionAt(s: number) {
    const station = mod(s, this.length);
    for (let i = this.sections.length - 1; i >= 0; i--) if (this.sections[i].s <= station) return this.sections[i].name;
    return this.name;
  }
  railAt(s: number) {
    const p = this.at(s);
    return lerp(p.rail, this.at(s + this.step).rail, mod(s, this.step) / this.step);
  }
  surfaceAt(lateral: number, s = 0) {
    const distance = Math.abs(lateral);
    if (this.id === 'nordschleife') {
      const p = this.at(s);
      if (p.bowl > 0.035 && lateral >= concrete.outer && lateral <= concrete.inner) return 'concrete';
      if (distance <= p.width + 0.45) return 'asphalt';
      return distance <= p.width + 3 && Math.abs(p.curvature) > 0.006 ? 'gravel' : 'grass';
    }
    return distance <= this.width + 0.6 ? 'asphalt' : distance <= this.width + 4.1 ? 'gravel' : 'grass';
  }

  crossfall(p: Waypoint, lateral: number) {
    return (elevation(p, lateral + 0.85) - elevation(p, lateral - 0.85)) / 1.7;
  }

  point(s: number, lateral: number, out: { x: number; y: number; z: number; h: number }) {
    const f = mod(s, this.length) / this.step;
    const a = this.node(Math.floor(f)), b = this.node(Math.floor(f) + 1), t = f % 1;
    out.h = a.h + angle(b.h - a.h) * t;
    out.x = lerp(a.x, b.x, t) + Math.cos(out.h) * lateral;
    out.z = lerp(a.z, b.z, t) - Math.sin(out.h) * lateral;
    out.y = lerp(elevation(a, lateral), elevation(b, lateral), t);
    return out;
  }

  project(x: number, z: number, hint: number, out: Projection, stationHint?: number) {
    let best = Infinity;
    const radius = this.id === 'monaco' ? 1 : 7;
    for (let j = hint - radius; j <= hint + radius; j++) {
      const a = this.node(j), b = this.node(j + 1);
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const ex = x - a.x - t * dx, ez = z - a.z - t * dz, d = ex * ex + ez * ez;
      const station = mod(a.s + t * this.step, this.length);
      const along = stationHint === undefined ? 0 : mod(station - stationHint + this.length / 2, this.length) - this.length / 2;
      const score = d + (this.id === 'monaco' ? 0.25 * along ** 2 + 0.08 * (j - hint) ** 2 : 0);
      if (score >= best) continue;
      best = score;
      out.index = mod(j, this.nodes.length);
      out.s = station;
      out.lateral = (ex * dz - ez * dx) / Math.hypot(dx, dz);
      out.y = lerp(elevation(a, out.lateral), elevation(b, out.lateral), t);
    }
  }
}
