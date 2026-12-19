import * as T from 'three';
import { mod, random } from '../core/math.ts';
import type { Track } from '../track/track.ts';

const ground = -2.05;
const turn = Math.PI * 2;
const smooth = T.MathUtils.smoothstep;

function ridgeHeight(heading: number, radius: number) {
  const t = heading;
  const ridge = (center: number, width: number, height: number) =>
    height * Math.pow(Math.max(0, 1 - Math.abs(radius - center) / width), 1.6);
  const spur = 18 * Math.sin(t * 11 + 0.4) + 10 * Math.sin(t * 27 - 1.7);
  const frontCenter = 490 + 41 * Math.sin(t * 3 - 0.2) + spur;
  const rearCenter = 665 + 40 * Math.sin(t * 4 + 0.7) - 0.6 * spur;
  const frontPeaks = 52 + 91 * Math.pow(0.5 + 0.5 * Math.sin(t * 7 + 1.3 * Math.sin(t * 3)), 2)
    + 51 * (0.5 + 0.5 * Math.sin(t * 13 + 1));
  const rearPeaks = 135 + 127 * Math.pow(0.5 + 0.5 * Math.sin(t * 6 + Math.sin(t * 5 + 2)), 2)
    + 35 * Math.sin(t * 17 - 0.6);
  const base = smooth(radius, 277, 440) * (12 + 8 * Math.sin(t * 9 + radius * 0.018));
  const striations = 6 * Math.sin(t * 45 + radius * 0.075) + 4 * Math.sin(t * 83 - radius * 0.21);
  const y = base + Math.max(ridge(frontCenter, 183, frontPeaks), ridge(rearCenter, 206, rearPeaks));
  return ground - 0.55 + y + striations * smooth(y, 3, 60);
}

function distanceToCircuit(track: Track, x: number, z: number) {
  let distance = Infinity;
  for (const point of track.nodes) {
    const dx = point.x - x, dz = point.z - z;
    distance = Math.min(distance, dx * dx + dz * dz);
  }
  return Math.sqrt(distance);
}

function mountains(track: Track, material: T.MeshStandardMaterial) {
  const sectors = 216, rings = 76, inner = 28, outer = 910;
  const angularStep = turn / sectors, radialStep = (outer - inner) / rings;
  const positions: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
  const pine = track.id === 'pine', summit = track.id === 'summit';
  const relief = pine ? 0.55 : summit ? 1.1 : 0.84;
  const meadow = new T.Color(pine ? 0x565e34 : summit ? 0x475845 : 0x415631);
  const scree = new T.Color(pine ? 0x8e8165 : 0x727975);
  const stone = new T.Color(0x353c47), snow = new T.Color(0xd6e0e0), color = new T.Color();
  for (let j = 0; j <= rings; j++) {
    const r = T.MathUtils.lerp(inner, outer, j / rings);
    for (let k = 0; k < sectors; k++) {
      const t = k / sectors * turn;
      const x = r * Math.sin(t), z = r * Math.cos(t);
      const ridge = ground + (ridgeHeight(t, r) - ground) * relief;
      const apron = r < 410 ? smooth(distanceToCircuit(track, x, z), 43, 102) : 1;
      const slopeBand = smooth(r, 55, 142) * (1 - smooth(r, 320, 458));
      const rolling = 6 + 14 * (0.5 + 0.5 * Math.sin(x * 0.017 + Math.sin(z * 0.028))) +
        15 * (0.5 + 0.5 * Math.sin(t * 4 + r * 0.026));
      const y = Math.max(ridge, ground - 0.12 + slopeBand * apron * rolling);
      positions.push(x, y, z);
      uv.push((x + y * 0.47) / 42, (z - y * 0.61) / 42);
      const radialSlope = (ridgeHeight(t, r + 4) - ridgeHeight(t, r - 4)) / 8;
      const tangentSlope = (ridgeHeight(t + 4 / r, r) - ridgeHeight(t - 4 / r, r)) / 8;
      const slope = Math.hypot(radialSlope, tangentSlope) * relief;
      const seam = 0.5 + 0.5 * Math.sin(y * 0.21 + t * 26 + Math.sin(r * 0.06));
      const treeline = 51 + 14 * Math.sin(t * 16);
      const snowline = (pine ? 190 : summit ? 101 : 148) + 27 * Math.sin(t * 13 + r * 0.042) + slope * 43;
      color.copy(meadow).lerp(scree, smooth(y, treeline - 16, treeline + 27));
      color.lerp(stone, smooth(slope + seam * 0.27, 0.22, 1.45));
      color.lerp(snow, smooth(y, snowline - 11, snowline + 13));
      color.multiplyScalar(0.8 + seam * 0.2).toArray(colors, colors.length);
      if (j === rings) continue;
      const a = j * sectors + k, b = j * sectors + (k + 1) % sectors;
      indices.push(a, a + sectors, b, b, a + sectors, b + sectors);
    }
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  mesh.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  mesh.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  const heightAt = (x: number, z: number, radius: number) => {
    if (radius < inner || radius >= outer) return ground;
    const column = mod(Math.atan2(x, z), turn) / angularStep;
    const edge = Math.floor(column), f = column - edge;
    // Resolve the point in the same two radial directions used by the mesh triangles.
    const left = radius * Math.sin((1 - f) * angularStep) / Math.sin(angularStep);
    const right = radius * Math.sin(f * angularStep) / Math.sin(angularStep);
    const row = (left + right - inner) / radialStep, ring = Math.floor(row);
    if (ring < 0 || ring >= rings) return ground;
    const along = row - ring, r0 = inner + ring * radialStep;
    const a = ring * sectors + edge, b = ring * sectors + (edge + 1) % sectors;
    const h = (index: number) => positions[index * 3 + 1];
    const lowWeight = 1 - along - right / r0;
    if (lowWeight >= 0) return h(a) * lowWeight + h(a + sectors) * along + h(b) * right / r0;
    const highWeight = left / (r0 + radialStep);
    return h(b) * (1 - along) + h(a + sectors) * highWeight + h(b + sectors) * (along - highWeight);
  };
  return { mesh: new T.Mesh(mesh, material), heightAt };
}

export function fir(detailed: boolean) {
  const rng = random(19682), positions: number[] = [], colors: number[] = [];
  const needle = new T.Color(0x253d33), tip = new T.Color(0x638054), bark = new T.Color(0x5c4d3e);
  const tri = (a: T.Vector3, b: T.Vector3, c: T.Vector3, root: T.Color, mid: T.Color, end: T.Color) => {
    positions.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    colors.push(...root.toArray(), ...mid.toArray(), ...end.toArray());
  };
  for (let i = 0; i < 6; i++) {
    const a = i * turn / 6, b = (i + 1) * turn / 6;
    const p = new T.Vector3(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13);
    const q = new T.Vector3(Math.cos(b) * 0.13, 0, Math.sin(b) * 0.13);
    const r = new T.Vector3(p.x * 0.3, 6.3, p.z * 0.3);
    const s = new T.Vector3(q.x * 0.3, 6.3, q.z * 0.3);
    tri(p, r, q, bark, bark, bark);
    tri(q, r, s, bark, bark, bark);
  }
  const tiers = detailed ? 13 : 7;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, branches = i < tiers - 2 ? (detailed ? 5 : 4) : 3;
    for (let j = 0; j < branches; j++) {
      const a = i * 2.4 + j * turn / branches + (rng() - 0.5) * 0.47;
      const y = 1.15 + t * 6.3 + (rng() - 0.5) * 0.38;
      const reach = (0.26 + 2.02 * Math.pow(1 - t, 1.28)) * (0.75 + rng() * 0.49);
      const place = (along: number, across: number, lift: number) => new T.Vector3(
        (Math.cos(a) * along - Math.sin(a) * across) * reach, y + lift,
        (Math.sin(a) * along + Math.cos(a) * across) * reach);
      const root = place(0, 0, 0.35), crest = place(0.43, 0, 0.43);
      const end = place(1, 0, -0.07 + rng() * 0.22);
      const left = place(0.48, -0.35, -0.23), right = place(0.53, 0.37, -0.18);
      const light = needle.clone().lerp(tip, 0.26 + rng() * 0.53);
      tri(root, left, crest, needle, light, needle);
      tri(root, crest, right, needle, needle, light);
      tri(crest, left, end, needle, light, tip);
      tri(crest, end, right, needle, tip, light);
      if (detailed) {
        tri(crest, place(0.78, -0.33, -0.13), place(0.65, -0.03, 0.24), needle, light, tip);
        tri(crest, place(0.73, 0.34, -0.15), place(0.68, 0.04, 0.27), needle, light, tip);
      }
    }
  }
  const peak = new T.Vector3(0, 8.15, 0);
  for (let i = 0; i < 5; i++) {
    const a = i * turn / 5, b = (i + 1) * turn / 5;
    tri(new T.Vector3(Math.cos(a) * 0.35, 7.07, Math.sin(a) * 0.35), peak,
      new T.Vector3(Math.cos(b) * 0.35, 7.07, Math.sin(b) * 0.35), needle, tip, needle);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function treelineFir() {
  const width = 64, height = 128, pixels = new Uint8Array(width * height * 4);
  const rng = random(98171);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const h = (y + 0.5) / height, across = 2 * (x + 0.5) / width - 1;
    const offset = across - 0.07 * Math.sin(h * 6.2) + 0.04 * h;
    const tier = mod(h * 11 + (across > 0 ? 0.25 : 0) + 0.15 * Math.sin(h * 31), 1);
    const silhouette = Math.pow(1 - h, 0.9) * (1.01 - tier * 0.47) * (0.88 + rng() * 0.24);
    const crown = h > 0.16 + 0.04 * Math.sin(across * 5) && Math.abs(offset) < silhouette;
    if (!crown && (h > 0.45 || Math.abs(offset) > 0.048 * (1 - h))) continue;
    const index = (y * width + x) * 4;
    const light = 0.68 + 0.21 * tier + 0.18 * rng() + 0.1 * h;
    pixels.set(crown ? [51 * light, 70 * light, 43 * light, 255] : [61, 50, 37, 255], index);
  }
  const map = new T.DataTexture(pixels, width, height);
  map.colorSpace = T.SRGBColorSpace;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.needsUpdate = true;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([
    -2.35, 0, 0, 2.35, 0, 0, 2.35, 8.65, 0, -2.35, 8.65, 0,
    0, 0, -2.35, 0, 0, 2.35, 0, 8.65, 2.35, 0, 8.65, -2.35,
  ], 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geometry.computeVertexNormals();
  return { geometry, material: new T.MeshLambertMaterial({ map, alphaTest: 0.42, side: T.DoubleSide }) };
}

export function landscape(track: Track, group: T.Group, rock = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.97 })) {
  const terrain = mountains(track, rock);
  group.add(terrain.mesh);
  const nearbyFir = fir(true), distantFir = fir(false), skylineFir = treelineFir();
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.DoubleSide });
  const rng = random(18971), transform = new T.Object3D(), tint = new T.Color();
  const cell = 72;
  for (let gx = -9; gx < 9; gx++) for (let gz = -9; gz < 9; gz++) {
    const cx = (gx + 0.5) * cell, cz = (gz + 0.5) * cell;
    const remoteCell = Math.hypot(cx, cz) > 420;
    const rows = remoteCell ? 9 : 10;
    const trees = [];
    for (let iz = 0; iz < rows; iz++) for (let ix = 0; ix < rows; ix++) {
      const x = (gx + (ix + rng()) / rows) * cell, z = (gz + (iz + rng()) / rows) * cell, r = Math.hypot(x, z);
      const grove = (track.id === 'pine' ? 0.87 : track.id === 'summit' ? 0.68 : 0.79) +
        0.23 * Math.sin(x * 0.027 + z * 0.019) * Math.sin(z * 0.033 - x * 0.019);
      const timberline = (track.id === 'summit' ? 83 : 108) + 18 * Math.sin(Math.atan2(x, z) * 7);
      if (r > 626 || rng() > grove || (!remoteCell && distanceToCircuit(track, x, z) < 34)) continue;
      const y = Math.max(ground, terrain.heightAt(x, z, r));
      if (y > timberline || r < 32) continue;
      trees.push({ x, y, z, height: 0.98 + rng() * 1.14, spread: 0.77 + rng() * 0.58,
        turn: rng() * turn, shade: 0.65 + rng() * 0.55 });
    }
    if (!trees.length) continue;
    const lod = new T.LOD();
    lod.position.set(cx, 0, cz);
    const skyline = new T.InstancedMesh(skylineFir.geometry, skylineFir.material, trees.length);
    const meshes = remoteCell ? [skyline] :
      [new T.InstancedMesh(nearbyFir, material, trees.length), new T.InstancedMesh(distantFir, material, trees.length), skyline];
    trees.forEach(({ x, y, z, height, spread, turn, shade }, i) => {
      transform.position.set(x - cx, y - 0.1, z - cz);
      transform.scale.set(spread * height, height, spread * height);
      transform.rotation.set(0.035 * Math.sin(turn), turn, 0.055 * Math.cos(turn));
      transform.updateMatrix();
      tint.setRGB(shade * (track.id === 'pine' ? 1.15 : 0.91), shade, shade * (track.id === 'summit' ? 1.18 : 0.92));
      for (const mesh of meshes) {
        mesh.setMatrixAt(i, transform.matrix);
        mesh.setColorAt(i, tint);
      }
    });
    meshes.forEach((mesh, i) => lod.addLevel(mesh, [0, 66, 122][i], 0.12));
    group.add(lod);
  }
}
