import * as T from 'three';
import { random } from '../core/math.ts';
import { concrete, elevation } from '../track/track.ts';
import type { Track, Waypoint } from '../track/track.ts';
import type { circuitSurfaces } from './circuit.ts';

type Surfaces = ReturnType<typeof circuitSurfaces>;
const graffiti = ['EIFEL!', '13  //  13', 'APEX', 'VOLLGAS', '→ → →', 'RINGLIEBE'];

// One vertex buffer per material and road chunk, including all disconnected strips.
class Ribbon {
  readonly xyz: number[] = [];
  readonly uv: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  vertex(p: Waypoint, lateral: number, lift: number, u: number, v: number, shade = 1) {
    this.xyz.push(p.x + Math.cos(p.h) * lateral, elevation(p, lateral) + lift, p.z - Math.sin(p.h) * lateral);
    this.uv.push(u, v);
    this.colors.push(shade, shade, shade);
  }
  join() {
    const i = this.xyz.length / 3 - 4;
    this.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  mesh(group: T.Group, material: T.Material) {
    if (!this.xyz.length) return;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

function signAtlas(labels: string[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas für Streckenbeschilderung nicht verfügbar');
  labels.forEach((text, i) => {
    const x = i % 4 * 256, y = Math.floor(i / 4) * 64, fan = graffiti.includes(text);
    const km = text.endsWith('km');
    if (!fan) {
      ctx.fillStyle = km ? '#e6e9dc' : '#142b30'; ctx.fillRect(x, y, 256, 64);
      ctx.fillStyle = km ? '#29695f' : '#a9d94e'; ctx.fillRect(x + 4, y + 4, 7, 56);
    }
    ctx.font = fan ? 'italic 900 51px sans-serif' : 'bold 39px sans-serif';
    ctx.fillStyle = fan ? ['#ede2cd', '#ebbf4a', '#c5e2ed'][i % 3] : km ? '#1c3338' : '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 131, y + 33, 232);
  });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map, alphaTest: 0.5, side: T.DoubleSide });
}

function wireFence() {
  const pixels = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    if ((x + y) % 16 === 0 || (x - y) % 16 === 0 || y < 2)
      pixels.set([125, 143, 148, 255], (y * 64 + x) * 4);
  }
  const map = new T.DataTexture(pixels, 64, 64);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.needsUpdate = true;
  return new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.48 });
}

export class EifelRoad {
  readonly cube = new T.BoxGeometry();
  readonly metal = new T.MeshStandardMaterial({ roughness: 0.55, metalness: 0.32 });
  readonly white = new T.MeshStandardMaterial({ color: 0xe9ede6 });
  readonly red = new T.MeshStandardMaterial({ color: 0xd73932 });
  readonly slabs = new T.MeshStandardMaterial({ color: 0xaaa69b, roughness: 0.95, vertexColors: true });
  readonly fence = wireFence();
  readonly signs: T.MeshBasicMaterial;
  private readonly labels: string[];

  constructor(track: Track) {
    this.labels = [...track.sections.map(section => section.name), ...Array.from({ length: 20 }, (_, i) => `${i + 1} km`),
      '150 m', '100 m', '50 m', 'GREEN HELL', ...graffiti];
    this.signs = signAtlas(this.labels);
  }

  build(track: Track, start: number, end: number, surfaces: Surfaces) {
    const group = new T.Group(), asphalt = new Ribbon(), slabs = new Ribbon(), gravel = new Ribbon(), grass = new Ribbon();
    const white = new Ribbon(), red = new Ribbon(), signs = new Ribbon(), fence = new Ribbon();
    const transform = new T.Object3D(), matrices: T.Matrix4[] = [], tints: number[] = [];
    const box = (p: Waypoint, l: number, y: number, w: number, h: number, d: number, color: number) => {
      transform.position.set(p.x + Math.cos(p.h) * l, elevation(p, l) + y, p.z - Math.sin(p.h) * l);
      transform.rotation.set(0, p.h, 0); transform.scale.set(w, h, d);
      transform.updateMatrix(); matrices.push(transform.matrix.clone()); tints.push(color);
    };
    const board = (p: Waypoint, l: number, text: string, lift: number, width: number, height: number) => {
      const id = this.labels.indexOf(text), u = id % 4 / 4, v = 1 - Math.floor(id / 4) / 32;
      for (const j of [0, 1]) for (const side of [-1, 1]) {
        signs.vertex(p, l + side * width / 2, lift + j * height,
          u + (side > 0 ? 0.002 : 0.248), v - (j ? 0.0005 : 0.03075));
      }
      signs.join();
      if (l) box(p, l, lift / 2, 0.12, lift, 0.12, 0x879697);
    };
    const rng = random(579 + start);
    for (let i = start; i < end; i++) {
      const p = track.node(i), q = track.node(i + 1), s = p.s;
      const band = (r: Ribbon, sign: number, lo: number, hi: number, lift: number, edge = lift) => {
        for (const a of [p, q]) for (const offset of sign < 0 ? [hi, lo] : [lo, hi]) {
          const l = sign * (a.width + offset);
          r.vertex(a, l, offset === lo ? lift : edge, l / 5, (a === p ? s : s + track.step) / 5);
        }
        r.join();
      };
      const concreteHere = p.bowl > 0.035;
      const patch = i % 151 < 4;
      for (let j = 0; j < 12; j++) {
        const r = concreteHere && j >= 4 && j < 10 ? slabs : asphalt;
        for (const a of [p, q]) for (const k of [j, j + 1]) {
          const l = k <= 4 ? T.MathUtils.lerp(-a.width, concrete.outer, k / 4)
            : k <= 10 ? T.MathUtils.lerp(concrete.outer, concrete.inner, (k - 4) / 6)
              : T.MathUtils.lerp(concrete.inner, a.width, (k - 10) / 2);
          const distance = Math.abs(l - a.ideal);
          const rubber = 0.31 * (1 - T.MathUtils.smoothstep(Math.abs(distance - 0.79), 0.04, 0.7));
          const shade = r === slabs ? 0.82 + 0.12 * Math.sin(Math.floor(i / 2) * 87) :
            0.97 - rubber - (patch && j >= 3 && j < 7 ? 0.23 : 0) + 0.045 * Math.sin(s * 0.13 + l);
          r.vertex(a, l, 0.02, l / 7, (a === p ? s : s + track.step) / 7, shade);
        }
        r.join();
      }
      if (concreteHere && i % 2 === 0) {
        for (const t of [0, 0.055]) for (const l of [concrete.outer, concrete.inner]) {
          const joint = track.point(s + t, l, { x: 0, y: 0, z: 0, h: 0 });
          slabs.xyz.push(joint.x, joint.y + 0.029, joint.z);
          slabs.colors.push(0.23, 0.23, 0.23); slabs.uv.push(0, 0);
        }
        slabs.join();
      }
      for (const sign of [-1, 1]) {
        const kerb = Math.abs(p.curvature) > 0.004;
        band(white, sign, -0.14, 0, 0.039);
        band(kerb ? (i % 4 < 2 ? red : white) : asphalt, sign, 0, 0.45, 0.02, kerb ? 0.058 : 0.02);
        const loose = track.surfaceAt(p.width + 1, s) === 'gravel';
        band(loose ? gravel : grass, sign, 0.45, 3, 0.015, 0);
        band(grass, sign, 3, 5.8, 0);
        band(grass, sign, 5.8, 9.2, 0, -7);
        const l = sign * p.rail, m = sign * q.rail;
        const ax = p.x + Math.cos(p.h) * l, az = p.z - Math.sin(p.h) * l, ay = elevation(p, l);
        const dx = q.x + Math.cos(q.h) * m - ax, dz = q.z - Math.sin(q.h) * m - az, dy = elevation(q, m) - ay;
        const length = Math.hypot(dx, dz);
        transform.rotation.set(-Math.atan2(dy, length), Math.atan2(dx, dz), 0, 'YXZ');
        for (const h of [0.48, 0.78]) {
          transform.position.set(ax + dx / 2, ay + dy / 2 + h, az + dz / 2);
          transform.scale.set(0.14, 0.27, Math.hypot(length, dy) + 0.028);
          transform.updateMatrix(); matrices.push(transform.matrix.clone());
          tints.push(h > 0.7 ? 0xb7bfc1 : 0x778791);
        }
        const fenced = p.width < 5.6 || sign > 0;
        if (i % 2 === 0) box(p, l + 0.15 * sign, fenced ? 1.5 : 0.49, 0.13, fenced ? 3.1 : 1, 0.15, 0x687777);
        if (fenced) {
          for (const a of [p, q]) for (const h of [0.92, 3.05])
            fence.vertex(a, sign * (a.rail + 0.15), h, (a === p ? s : s + track.step) / 2, h / 2);
          fence.join();
        }
      }
      if (i % 107 === 7 && !p.bowl && p.width > 3.7) {
        const col = this.labels.indexOf(graffiti[Math.floor(rng() * graffiti.length)]);
        const shift = (rng() - 0.5) * 3;
        for (const a of [p, q]) for (const side of [-1, 1]) {
          signs.vertex(a, shift + side * 1.9, 0.038, col % 4 / 4 + (side > 0 ? 0.002 : 0.248),
            1 - Math.floor(col / 4) / 32 - (a === q ? 0.0005 : 0.03075));
        }
        signs.join();
      }
      const section = track.sections.find(section => section.s >= s && section.s < s + track.step);
      if (section && section.name !== 'T13') {
        board(p, -p.rail - 2.2, section.name, 3.35, 4.1, 1.02);
        box(p, p.rail + 1.7, 0.7, 0.5, 1.42, 0.38, 0xf76414);
        box(p, p.rail + 1.7, 1.56, 0.33, 0.34, 0.33, 0xf1f0ea);
        box(p, p.rail + 2.6, 1.96, 2.7, 0.16, 2.4, 0x53646a);
        box(p, p.rail + 3.4, 0.9, 0.18, 2.1, 2, 0x64747b);
      }
      if (s && s % 1000 === 0) board(p, p.rail + 1.4, `${s / 1000} km`, 2, 2.3, 0.65);
      for (const d of [150, 100, 50]) {
        if (track.at(s + d).curvature ** 2 > 0.022 ** 2 && Math.abs(track.at(s + d - 2).curvature) <= 0.022)
          board(p, p.rail + 0.83, `${d} m`, 1.38, 1.48, 0.68);
      }
      if (s === 19080 || s === 17880 || s === 3970) {
        for (const side of [-1, 1]) box(p, side * (p.rail + 1.5), 2.6, 1.2, 8.2, 3, 0x888983);
        box(p, 0, 6.6, p.rail * 2 + 6, 1.55, 4, 0x5a666e);
        board(track.at(s - 4), 0, 'GREEN HELL', 5.96, 6, 1.28);
      }
      for (const bridge of track.bridges) if (Math.abs(s - bridge - 12) < 14)
        for (const side of [-1, 1]) box(p, side * (p.rail + 0.2), -0.48, 0.62, 1.2, 2.4, 0x969a96);
      if (s % 6 === 0 && (Math.abs(s - 14200) < 80 || Math.abs(s - 14920) < 65 || Math.abs(s - 18400) < 120)) {
        const l = p.rail + 1.5;
        for (let j = 0; j < 4; j++) {
          const a = track.at(s + j * 1.5);
          box(a, l, 0.89, 0.43, 1.32, 0.43, [0x3874bd, 0xc53237, 0xffc038, 0xffffff][Math.floor(rng() * 4)]);
          box(a, l, 1.67, 0.28, 0.31, 0.29, 0xc7946f);
        }
        if (i % 6 === 0) {
          box(p, p.rail + 7, 0.4, 4.2, 3.5, 3, 0xeeeece);
          box(p, p.rail + 7, 2.16, 5, 0.31, 3.9, rng() > 0.5 ? 0x3975ae : 0xc83c2f);
          box(p, p.rail + 4.85, 1.23, 0.08, 0.79, 2.1, 0x273b44);
        }
      }
    }
    asphalt.mesh(group, surfaces.asphalt); slabs.mesh(group, this.slabs);
    gravel.mesh(group, surfaces.gravel); grass.mesh(group, surfaces.grass);
    red.mesh(group, this.red); white.mesh(group, this.white);
    signs.mesh(group, this.signs); fence.mesh(group, this.fence);
    const fixtures = new T.InstancedMesh(this.cube, this.metal, matrices.length), tint = new T.Color();
    matrices.forEach((m, i) => { fixtures.setMatrixAt(i, m); fixtures.setColorAt(i, tint.setHex(tints[i])); });
    fixtures.castShadow = fixtures.receiveShadow = true;
    group.add(fixtures);
    return group;
  }
}
