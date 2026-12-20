import * as T from 'three';
import { random } from '../core/math.ts';
import { gridSlot } from '../track/track.ts';
import type { Track } from '../track/track.ts';
import { batch } from './batch.ts';
import { Eifel } from './eifel.ts';
import { FinishFlag } from './finish-flag.ts';
import { landscape } from './landscape.ts';
import { covered, monacoCity } from './monaco.ts';
import type { KeepOut } from './monaco.ts';
import { StartLights } from './start-lights.ts';

export const paint = (color: T.ColorRepresentation, roughness = 0.83, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

function groundDetail(material: T.MeshStandardMaterial, kind: 'grass' | 'gravel') {
  const grass = kind === 'grass';
  material.customProgramCacheKey = () => `ground-${kind}`;
  material.onBeforeCompile = shader => {
    shader.vertexShader = `varying vec2 groundXZ;\n${shader.vertexShader}`.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ngroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `
      varying vec2 groundXZ;
      float groundHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * .1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float groundNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(groundHash(i), groundHash(i + vec2(1,0)), f.x),
          mix(groundHash(i + vec2(0,1)), groundHash(i + vec2(1,1)), f.x), f.y);
      }
      ${shader.fragmentShader}`.replace('#include <map_fragment>', `
        #include <map_fragment>
        float groundVariation = .65 * groundNoise(groundXZ * ${grass ? '.16' : '.38'}) +
          .35 * groundNoise(groundXZ * ${grass ? '1.6' : '5.1'});
        diffuseColor.rgb *= ${grass
          ? 'mix(vec3(.64,.77,.59), vec3(1.35,1.19,.96), smoothstep(.16,.84,groundVariation))'
          : 'mix(vec3(.78,.74,.66), vec3(1.19,1.14,1.05), groundVariation)'};
      `).replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${grass ? '.94, .50' : '.89, .38'} + .08 * groundVariation);
      `);
  };
}

function surfaceMaps(loader: T.TextureLoader, material: T.MeshStandardMaterial, stem: string, anisotropy: number,
  tint: T.ColorRepresentation, normalStrength: number, albedoAlso: T.MeshStandardMaterial[] = []) {
  const configure = (texture: T.Texture) => {
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = anisotropy;
    return texture;
  };
  const base = material.map;
  const asset = `${import.meta.env.BASE_URL}assets/materials/${stem}`;
  loader.load(`${asset}-color.jpg`, texture => {
    texture.colorSpace = T.SRGBColorSpace;
    material.map = configure(texture);
    material.color.set(tint);
    material.needsUpdate = true;
    for (const other of albedoAlso) {
      other.map = texture;
      other.needsUpdate = true;
    }
    if (base && base !== texture) base.dispose();
  }, undefined, error => console.error(`Die lokale ${stem}-Farbtextur konnte nicht geladen werden.`, error));
  loader.load(`${asset}-normal.jpg`, texture => {
    material.normalMap = configure(texture);
    material.normalScale.setScalar(normalStrength);
    material.needsUpdate = true;
  }, undefined, error => console.error(`Die lokale ${stem}-Normalmap konnte nicht geladen werden.`, error));
  loader.load(`${asset}-roughness.jpg`, texture => {
    material.roughnessMap = configure(texture);
    material.needsUpdate = true;
  }, undefined, error => console.error(`Die lokale ${stem}-Rauheitsmap konnte nicht geladen werden.`, error));
  loader.load(`${asset}-ao.jpg`, texture => {
    material.aoMap = configure(texture);
    material.aoMapIntensity = 0.52;
    material.needsUpdate = true;
  }, undefined, error => console.error(`Die lokale ${stem}-AO-Map konnte nicht geladen werden.`, error));
}

export function label(text: string, background: string, foreground: string, ratio = 4, caption?: string) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512 / ratio;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D nicht verfügbar');
  ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height);
  if (caption) {
    ctx.strokeStyle = foreground; ctx.lineWidth = 3; ctx.strokeRect(7, 7, c.width - 14, c.height - 14);
    ctx.fillStyle = foreground; ctx.font = `700 ${Math.floor(c.height * 0.14)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(caption, c.width / 2, c.height * 0.78);
  }
  ctx.fillStyle = foreground; ctx.font = `900 ${Math.floor(c.height * (caption ? 0.50 : 0.68))}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height * (caption ? 0.43 : 0.54), c.width - 34);
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide });
}

type Lateral = number | ((node: number) => number);

function strip(track: Track, target: T.Group, a: Lateral, b: Lateral, lift: number, material: T.Material,
  mask: (i: number) => boolean = () => true, lower = lift, start = 0, count = track.nodes.length,
  atGround?: 'a' | 'b', texture?: 'asphalt' | 'gravel' | 'grass') {
  const xyz: number[] = [], uv: number[] = [], indices: number[] = [], colors: number[] = [];
  const point = { x: 0, y: 0, z: 0, h: 0 };
  const columns = texture === 'asphalt' ? 32 : 1;
  const tiles = Math.round(track.length / 7);
  for (let i = 0; i <= count; i++) {
    const s = (start + i) * track.step;
    const phase = s / track.length * Math.PI * 2;
    const line = 2.3 * Math.sin(phase * 5 + 0.9) + 1.15 * Math.sin(phase * 9);
    const strength = 0.29 + 0.11 * Math.sin(phase * 17);
    const from = typeof a === 'number' ? a : a(start + i), to = typeof b === 'number' ? b : b(start + i);
    for (let j = 0; j <= columns; j++) {
      const t = j / columns, lateral = T.MathUtils.lerp(from, to, t);
      track.point(s, lateral, point);
      const groundEdge = (j === 0 && atGround === 'a') || (j === columns && atGround === 'b');
      xyz.push(point.x, groundEdge ? -2.06 : point.y + T.MathUtils.lerp(lift, lower, t), point.z);
      if (texture === 'asphalt') {
        uv.push(lateral / 7, s / track.length * tiles);
        const distance = Math.abs(lateral - line);
        const rubber = 1 - T.MathUtils.smoothstep(Math.abs(distance - 0.73), 0.1, 0.65);
        const wear = 1 - strength * rubber - 0.09 * (1 - T.MathUtils.smoothstep(distance, 0.7, 2.0));
        const patch = 0.96 + 0.04 * Math.sin(phase * 57 + 0.61 * lateral);
        const shade = wear * patch;
        colors.push(shade, shade, shade);
      } else {
        const meters = texture === 'grass' ? 4 : 7;
        uv.push(point.x / meters, -point.z / meters);
      }
    }
    if (i < count && mask(start + i)) for (let j = 0; j < columns; j++) {
      const k = i * (columns + 1) + j, next = k + columns + 1;
      indices.push(k, next, k + 1, k + 1, next, next + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  if (colors.length) geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const m = new T.Mesh(geometry, material); m.receiveShadow = true; target.add(m);
}

function box(group: T.Group, material: T.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  const mesh = new T.Mesh(new T.BoxGeometry(sx, sy, sz), material);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  return mesh;
}

export function circuitSurfaces(anisotropy: number, manager: T.LoadingManager) {
  const asphalt = new T.MeshPhysicalMaterial({ color: 0x45484b, vertexColors: true, roughness: 0.8,
    metalness: 0.03, clearcoat: 0.08, clearcoatRoughness: 0.45 });
  const gravel = paint(0x8c7965, 0.94), grass = paint(0x3e512d, 0.98);
  const rock = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.97 });
  const grain = new Uint8Array(64 * 64 * 4), noise = random(9187);
  for (let i = 0; i < grain.length; i += 4) {
    grain[i] = grain[i + 1] = grain[i + 2] = 217 + noise() * 38;
    grain[i + 3] = 255;
  }
  const tarmac = new T.DataTexture(grain, 64, 64);
  tarmac.wrapS = tarmac.wrapT = T.RepeatWrapping;
  tarmac.magFilter = T.LinearFilter; tarmac.minFilter = T.LinearMipmapLinearFilter;
  tarmac.generateMipmaps = true; tarmac.needsUpdate = true; asphalt.map = tarmac;
  const pitAsphalt = paint(0x505e66), sideMaterial = paint(0xb3ba9a);
  sideMaterial.side = T.DoubleSide;
  const loader = new T.TextureLoader(manager);
  surfaceMaps(loader, asphalt, 'asphalt', anisotropy, 0xc3c7c9, 0.85, [pitAsphalt]);
  groundDetail(gravel, 'gravel'); groundDetail(grass, 'grass'); groundDetail(sideMaterial, 'grass');
  surfaceMaps(loader, gravel, 'gravel', anisotropy, 0x847564, 1.05, [rock]);
  surfaceMaps(loader, grass, 'grass', anisotropy, 0xe7eece, 1.05, [sideMaterial]);
  return { asphalt, gravel, grass, pitAsphalt, sideMaterial, rock };
}

function arcadeRoad(track: Track, group: T.Group, surfaces: ReturnType<typeof circuitSurfaces>,
  paintWhite: T.Material, steel: T.Material, zinc: T.Material) {
  const { asphalt, gravel, grass, sideMaterial, rock } = surfaces;
  const red = paint(0xfa4648), railValley = paint(0x60727a, 0.5, 0.48);
  for (const material of [steel, zinc, railValley]) material.side = T.DoubleSide;
  const railProfile = [[0.08, 0.49], [-0.08, 0.56], [-0.09, 0.65], [0.07, 0.72],
    [-0.09, 0.80], [-0.08, 0.89], [0.08, 0.96]];
  const monaco = track.id === 'monaco', tunnel = track.tunnel;
  if (!monaco) {
    landscape(track, group, rock);
    const dirt = new T.PlaneGeometry(2300, 2300);
    dirt.rotateX(-Math.PI / 2);
    const groundUv = dirt.getAttribute('uv'), groundPosition = dirt.getAttribute('position');
    for (let i = 0; i < groundUv.count; i++) groundUv.setXY(i, groundPosition.getX(i) / 4, -groundPosition.getZ(i) / 4);
    const ground = new T.Mesh(dirt, grass); ground.position.y = -2.05; ground.receiveShadow = true; group.add(ground);
  }
  const n = track.nodes.length;
  const edgeAt = (i: number) => track.node(i).width, railAt = (i: number) => track.node(i).rail;
  const paved = (i: number) => {
    const s = i * track.step;
    return Math.max(railAt(i) + 0.3, tunnel && s > tunnel.start - 1 && s < tunnel.end + 1 ? 6.35 : 0);
  };
  const span = (base: (i: number) => number, a: number, b: number, sign: number): [Lateral, Lateral] =>
    sign > 0 ? [i => base(i) + a, i => base(i) + b] : [i => -base(i) - b, i => -base(i) - a];
  for (let start = 0; start < n; start += 48) {
    const section = new T.Group(); group.add(section);
    const count = Math.min(48, n - start), yes = () => true;
    if (monaco) strip(track, section, i => -paved(i), paved, 0.02, asphalt, yes, 0.02, start, count, undefined, 'asphalt');
    else strip(track, section, -track.width, track.width, 0.02, asphalt, yes, 0.02, start, count, undefined, 'asphalt');
    for (const sign of [-1, 1]) {
      const bands = (a: number, b: number, height: number, mat: T.Material, texture?: 'gravel' | 'grass') => {
        const [x, y] = span(edgeAt, a, b, sign);
        strip(track, section, x, y, height, mat, yes, height, start, count, undefined, texture);
      };
      if (!monaco) {
        const edge = track.width * sign;
        bands(0, 4.1, -0.035, gravel, 'gravel'); bands(4.1, 7.6, -0.035, grass, 'grass');
        if (sign > 0) strip(track, section, edge + 7.6, edge + 12.5, -0.05, sideMaterial, yes, 0, start, count, 'b', 'grass');
        else strip(track, section, edge - 12.5, edge - 7.6, 0, sideMaterial, yes, -0.05, start, count, 'a', 'grass');
      }
      bands(-0.2, 0, 0.041, paintWhite);
      for (const [phase, mat] of [red, paintWhite].entries()) {
        const [x, y] = span(edgeAt, 0, 0.72, sign);
        strip(track, section, x, y, 0.08, mat, i => Math.floor(i / 2) % 2 === phase, 0.08, start, count);
      }
      for (let k = 1; k < railProfile.length; k++) {
        const [a, y] = railProfile[k - 1], [b, z] = railProfile[k];
        strip(track, section, i => sign * (railAt(i) + a), i => sign * (railAt(i) + b), y,
          k === 3 || k === 4 ? railValley : zinc, yes, z, start, count);
      }
    }
    batch(section, true);
  }
  const obj = new T.Object3D(), point = { x: 0, y: 0, z: 0, h: 0 };
  const posts = new T.InstancedMesh(new T.BoxGeometry(0.18, 1.03, 0.19), steel, Math.ceil(n / 4) * 2);
  const markers = new T.InstancedMesh(new T.BoxGeometry(0.068, 0.105, 0.22),
    paint(0xffc15f, 0.35), Math.ceil(n / 12) * 2);
  let post = 0;
  let marker = 0;
  for (let i = 0; i < n; i += 4) for (const side of [-1, 1]) {
    track.point(i * track.step, side * (railAt(i) + 0.16), point);
    obj.position.set(point.x, point.y + 0.45, point.z); obj.rotation.set(0, point.h, 0); obj.updateMatrix();
    posts.setMatrixAt(post++, obj.matrix);
    if (i % 12 === 0) {
      track.point(i * track.step, side * (railAt(i) - 0.12), point);
      obj.position.set(point.x, point.y + 0.85, point.z); obj.updateMatrix();
      markers.setMatrixAt(marker++, obj.matrix);
    }
  }
  group.add(posts, markers);
}

export function monacoSites(track: Track) {
  const point = { x: 0, y: 0, z: 0, h: 0 }, s = 2814, reach = 23.3;
  const a = track.point(s - reach, 8.75, { x: 0, y: 0, z: 0, h: 0 });
  const b = track.point(s + reach, 8.75, { x: 0, y: 0, z: 0, h: 0 });
  const h = Math.atan2(b.x - a.x, b.z - a.z), c = Math.cos(h), sin = Math.sin(h);
  track.point(s, 0, point);
  const stand = { x: (a.x + b.x) / 2 + 0.7 * c, y: point.y, z: (a.z + b.z) / 2 - 0.7 * sin, h };
  const keepOut: KeepOut[] = [
    { x: stand.x + 4.125 * c, z: stand.z - 4.125 * sin, h, halfLat: 5.8, halfAlong: 24.3, y: stand.y - 0.1 },
  ];
  track.point(29, -29, point);
  keepOut.push({ x: point.x, z: point.z, h: point.h, halfLat: 4.5, halfAlong: 23.5, y: point.y });
  track.point(13, -21.5, point);
  keepOut.push({ x: point.x, z: point.z, h: point.h, halfLat: 5, halfAlong: 57, y: point.y - 0.3 });
  return { stand, keepOut };
}

function monacoTunnel(track: Track, group: T.Group) {
  if (!track.tunnel) return;
  const [start, end] = [track.tunnel.start, track.tunnel.end];
  const profile: readonly [number, number][] = [
    [-6.2, 0], [-6.2, 3.8], [-5.2, 4.9], [-3.6, 5.7], [0, 6.1],
    [3.6, 5.7], [5.2, 4.9], [6.2, 3.8], [6.2, 0],
  ];
  const segments = Math.ceil((end - start) / 4), positions: number[] = [], indices: number[] = [];
  const point = { x: 0, y: 0, z: 0, h: 0 };
  for (let i = 0; i <= segments; i++) {
    const s = start + (end - start) * i / segments;
    for (const [lateral, height] of profile) {
      track.point(s, lateral, point);
      positions.push(point.x, point.y + height, point.z);
    }
    if (i < segments) for (let j = 0; j < profile.length - 1; j++) {
      const a = i * profile.length + j, b = a + profile.length;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const shell = new T.Mesh(geometry, paint(0x67696a, 0.92));
  shell.material.side = T.DoubleSide;
  // Stands in for the tunnel lighting; ambient alone tints the ceiling with the ground bounce.
  shell.material.emissive.setHex(0x45423b);
  shell.receiveShadow = true;
  group.add(shell);

  const lamps = new T.InstancedMesh(new T.BoxGeometry(0.92, 0.11, 0.48),
    new T.MeshBasicMaterial({ color: 0xffdf9c }), Math.floor((end - start) / 22));
  let lamp = 0;
  for (let s = start + 11; s < end; s += 22) {
    track.point(s, 0, point);
    transformAt(track, s, 5.72, lamps, lamp++, point);
  }
  lamps.count = lamp;
  group.add(lamps);
}

function transformAt(track: Track, s: number, y: number, mesh: T.InstancedMesh,
  index: number, point: { x: number; y: number; z: number; h: number }) {
  track.point(s, 0, point);
  const transform = new T.Object3D();
  transform.position.set(point.x, point.y + y, point.z);
  transform.rotation.y = point.h;
  transform.updateMatrix();
  mesh.setMatrixAt(index, transform.matrix);
}

export function circuit(track: Track, group: T.Group, surfaces: ReturnType<typeof circuitSurfaces>) {
  const { pitAsphalt } = surfaces;
  const accent = track.id === 'pine' ? '#ffd384' : track.id === 'summit' ? '#a4e7ff' : '#bcff48';
  const paintWhite = paint(0xe4f6ed), steel = paint(0x82959c, 0.34, 0.6);
  const zinc = paint(0xc8d4d7, 0.36, 0.55), dark = paint(0x16252d);
  const obj = new T.Object3D(), point = { x: 0, y: 0, z: 0, h: 0 };
  const n = track.nodes.length;
  const stream = track.id === 'nordschleife' ? new Eifel(track, group, surfaces) : undefined;
  const sites = track.id === 'monaco' ? monacoSites(track) : undefined;
  const scenery = sites ? monacoCity(track, group, sites.keepOut) : undefined;
  if (!stream) arcadeRoad(track, group, surfaces, paintWhite, steel, zinc);
  if (sites) monacoTunnel(track, group);
  const grid = new T.Group(); group.add(grid);
  track.point(0, 0, point); grid.position.set(point.x, point.y, point.z); grid.rotation.y = point.h;
  const square = stream ? track.width / 8 : 1.03;
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    const l = (i - 7.5) * square;
    box(grid, (i + j) % 2 ? paintWhite : dark, l, 0.055 + track.at(0).bank * l + track.at(0).grade * j * 0.52,
      j * 0.52, square, 0.035, 0.52);
  }
  const markings: number[] = [];
  const mark = (s: number, lateral: number, length: number, width: number) => {
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const i of [0, 1, 2, 1, 3, 2]) {
      const [along, side] = corners[i];
      track.point(s + along * length / 2, lateral + side * width / 2, point);
      markings.push(point.x, point.y + 0.038, point.z);
    }
  };
  for (let i = 0; i < (stream ? 16 : 8); i++) {
    const { s, lateral } = gridSlot(i, 8, track);
    mark(s + 2.45, lateral, 0.17, 2.7);
    for (const side of [-1, 1]) mark(s + 1.88, lateral + side * 1.28, 1.2, 0.14);
  }
  const gridPaint = new T.BufferGeometry();
  gridPaint.setAttribute('position', new T.Float32BufferAttribute(markings, 3));
  gridPaint.computeVertexNormals();
  const markingsMesh = new T.Mesh(gridPaint, paintWhite);
  markingsMesh.receiveShadow = true; group.add(markingsMesh);
  for (const x of [-10.2, 10.2]) box(grid, steel, x, 3.3, 3, 0.54, 6.7, 0.66);
  box(grid, dark, 0, 6.7, 3, 21, 1.72, 0.88);
  const banner = new T.Mesh(new T.PlaneGeometry(14, 1.46),
    label(track.id === 'ridge' ? 'RIESHAPE  /  RIDGE' : track.name.toUpperCase(), '#101e26', accent, 7));
  banner.position.set(0, 6.7, 2.54); banner.rotation.y = Math.PI; grid.add(banner);
  const startLights = new StartLights();
  startLights.group.position.set(0, 5.23, 2.86);
  startLights.group.rotation.x = -0.16;
  grid.add(startLights.group);
  const finishFlag = new FinishFlag();
  finishFlag.group.position.set(9.3, 3.1, 1.8);
  grid.add(finishFlag.group);

  if (stream) {
    const control = new T.Group();
    track.point(-19, -14, point);
    control.position.set(point.x, point.y, point.z); control.rotation.y = point.h;
    box(control, zinc, 0, 1.2, 0, 6, 7, 32);
    box(control, dark, 3.1, 3.7, 0, 0.2, 1.55, 31);
    box(control, paintWhite, 0, 4.94, 0, 7.9, 0.46, 33);
    const sign = new T.Mesh(new T.PlaneGeometry(6, 1.5), label('T13', '#254038', accent));
    sign.position.set(3.3, 1.95, 0); sign.rotation.y = Math.PI / 2;
    control.add(sign); group.add(control);
    batch(grid, true);
    return { startLights, finishFlag, stream, obstacles: [control], scenery };
  }

  strip(track, group, -26, -17, -0.08, pitAsphalt, () => true, -0.08, -22, 57);
  strip(track, group, -25.5, -25.3, -0.035, paintWhite, i => i % 3 !== 0, -0.035, -22, 57);
  const roof = paint(track.id === 'ridge' ? 0xbde555 : accent), glass = paint(0x3e6578, 0.23, 0.55);
  const pit = new T.Group(); group.add(pit); track.point(29, -29, point);
  pit.position.set(point.x, point.y, point.z); pit.rotation.y = point.h;
  box(pit, dark, 0, 2, 0, 6, 4, 45); box(pit, roof, 0, 4.2, 0, 8, 0.36, 46);
  for (let i = -3; i <= 3; i++) box(pit, glass, 3.05, 1.7, i * 6.3, 0.16, 2.9, 5.5);
  const stand = new T.Group(); group.add(stand);
  if (sites) {
    stand.position.set(sites.stand.x, sites.stand.y, sites.stand.z); stand.rotation.y = sites.stand.h;
  } else {
    track.point(-20, 27, point);
    stand.position.set(point.x, point.y, point.z); stand.rotation.y = point.h;
  }
  const concrete = paint(0x969da0), tread = paint(0xc0c6c5), roofMetal = paint(0x3c5965, 0.46, 0.48);
  const count = 7 * 54;
  const seats = new T.InstancedMesh(new T.BoxGeometry(0.47, 0.10, 0.48), paint(0xffffff, 0.68), count);
  const backs = new T.InstancedMesh(new T.BoxGeometry(0.09, 0.32, 0.48), seats.material, count);
  const bodies = new T.InstancedMesh(new T.BoxGeometry(0.24, 0.36, 0.33), paint(0xffffff), count);
  const heads = new T.InstancedMesh(new T.IcosahedronGeometry(0.116, 0), paint(0xffffff), count);
  const rng = random(726), color = new T.Color(), palette = [0x1d7085, 0xd13842, 0xe7b950, 0x346080];
  let chair = 0, person = 0;
  const place = (mesh: T.InstancedMesh, index: number, x: number, y: number, z: number, tint: number) => {
    obj.position.set(x, y, z); obj.updateMatrix();
    mesh.setMatrixAt(index, obj.matrix); mesh.setColorAt(index, color.setHex(tint));
  };
  obj.rotation.set(0, 0, 0);
  for (let i = 0; i < 7; i++) {
    const x = i * 1.04, y = 0.38 + i * 0.53;
    box(stand, concrete, x, y / 2 - 0.28, 0, 1.04, y + 0.56, 45);
    box(stand, tread, x - 0.25, y, 0, 0.50, 0.07, 45.1);
    for (const aisle of [-15, 0, 15]) {
      box(stand, tread, x - 0.57, y - 0.24, aisle, 0.44, 0.13, 1.5);
      box(stand, zinc, x - 0.59, y + 0.54, aisle - 0.68, 0.05, 0.85, 0.05);
      box(stand, zinc, x - 0.14, y + 0.91, aisle - 0.68, 1.21, 0.045, 0.045).rotation.z = 0.47;
    }
    for (let j = 0; j < 54; j++) {
      const z = (j - 26.5) * 0.81;
      if ([-15, 0, 15].some(aisle => Math.abs(z - aisle) < 1)) continue;
      const tint = palette[Math.floor((z + 23) / 8 + i / 3) % palette.length];
      place(seats, chair, x + 0.16, y + 0.28, z, tint);
      place(backs, chair++, x + 0.39, y + 0.45, z, tint);
      if (rng() < 0.34) {
        place(bodies, person, x + 0.10, y + 0.51, z, palette[Math.floor(rng() * palette.length)]);
        place(heads, person++, x + 0.08, y + 0.78, z, rng() < 0.5 ? 0xd79c75 : 0x965e43);
      }
    }
  }
  seats.count = backs.count = chair; bodies.count = heads.count = person;
  for (const z of [-21, -10.5, 0, 10.5, 21]) {
    box(stand, steel, 7.4, 3.55, z, 0.28, 7.7, 0.25);
    box(stand, steel, 4.5, 6.69, z, 9.7, 0.23, 0.19).rotation.z = 0.13;
    box(stand, steel, 5.7, 6.30, z, 3.9, 0.11, 0.12).rotation.z = 0.35;
  }
  const canopy = new T.Group();
  canopy.position.set(3.9, 6.9, 0); canopy.rotation.z = 0.13;
  box(canopy, roofMetal, 0, 0, 0, 10.1, 0.17, 46.5);
  box(canopy, zinc, -5.05, -0.07, 0, 0.16, 0.29, 46.6);
  for (let j = -11; j <= 11; j++) box(canopy, zinc, 0, 0.11, j * 2, 10.1, 0.045, 0.07);
  batch(canopy, true); stand.add(canopy);
  box(stand, steel, -0.66, 0.91, 0, 0.08, 0.09, 45);
  for (let j = -10; j <= 10; j++) box(stand, steel, -0.66, 0.51, j * 2.15, 0.07, 0.88, 0.07);
  batch(grid, true); batch(pit, true); batch(stand, true);
  stand.add(seats, backs, bodies, heads);

  const brands = [
    label('NORVA', '#d2f179', '#172630', 4, 'PERFORMANCE TYRES'),
    label('VELOCITY LAB', '#203746', '#e7f7ff', 4, 'RACE ENGINEERING'),
    label('ALTURA', '#a02c34', '#fff4e7', 4, 'MOTORSPORT'),
    label('NORTH / 82', '#eaf2ef', '#273746', 4, `${track.name.toUpperCase()} PARTNER`),
  ];
  const billboard = new T.PlaneGeometry(5.6, 1.4);
  const brakeSign = new T.PlaneGeometry(1.3, 0.95);
  const distances = [150, 100, 50];
  const braking = distances.map(distance => label(String(distance), '#f2f6f1', '#152633', 1.37, 'M'));
  const signHardware = new T.Group(); group.add(signHardware);
  const mountedSign = (geometry: T.PlaneGeometry, material: T.Material, lateralAngle: number, elevation: number, wide: boolean) => {
    const sign = new T.Group(); signHardware.add(sign);
    sign.position.set(point.x, point.y, point.z); sign.rotation.y = point.h + lateralAngle;
    const { width, height } = geometry.parameters;
    const panel = new T.Mesh(geometry, material);
    panel.position.set(0, elevation, 0.073); sign.add(panel);
    box(sign, dark, 0, elevation, 0, width + 0.10, height + 0.10, 0.14);
    for (const x of wide ? [-width * 0.35, width * 0.35] : [0]) {
      box(sign, steel, x, elevation * 0.52, -0.09, 0.10, elevation * 1.15, 0.14);
      box(sign, concrete, x, 0.07, -0.09, 0.29, 0.14, 0.29);
    }
    batch(sign, true);
  };
  for (let i = 0; i < 25; i++) {
    const s = i * track.length / 25 + 15, side = i % 2 ? -1 : 1;
    if (covered(track, s, 6)) continue;
    track.point(s, side * (sites ? track.railAt(s) + 0.35 : 16.5), point);
    mountedSign(billboard, brands[i % brands.length], -side * Math.PI / 2, 1.65, true);
  }
  for (let i = 0; i < n; i += 9) {
    if (Math.abs(track.node(i).curvature) < 0.023 || Math.abs(track.node(i - 9).curvature) >= 0.023) continue;
    for (let j = 0; j < 3; j++) {
      const s = i * track.step - distances[j];
      if (covered(track, s, 2)) continue;
      track.point(s, track.node(Math.round(s / track.step)).width + 2.2, point);
      mountedSign(brakeSign, braking[j], Math.PI, 1.34, false);
    }
  }

  return { startLights, finishFlag, stream, obstacles: [pit, stand], scenery };
}
