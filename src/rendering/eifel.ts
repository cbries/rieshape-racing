import * as T from 'three';
import { mod } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import type { Car } from '../vehicles/car.ts';
import type { circuitSurfaces } from './circuit.ts';
import { EifelRoad } from './eifel-road.ts';
import type { Tile, TileRequest } from './eifel-terrain.ts';
import TerrainWorker from './eifel-worker.ts?worker&inline';
import { fir, treelineFir } from './landscape.ts';

export const tileSize = 192;
const roadNodes = 96;
const key = ({ x, z }: TileRequest) => `${x}:${z}`;
const radius = [365, 500, 620, 770, 910];

function terrainMesh(tile: Tile, material: T.Material) {
  const { x, z, size, heights, divisions: n } = tile;
  const xyz: number[] = [], uv: number[] = [], triangles: number[] = [], stride = n + 1;
  const vertex = (i: number, j: number, drop = 0) => {
    const tx = x + i * size / n, tz = z + j * size / n;
    xyz.push(tx, heights[j * stride + i] - drop, tz);
    uv.push(tx / 5, -tz / 5);
  };
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    vertex(i, j);
    if (i === n || j === n) continue;
    const a = j * stride + i, b = a + stride;
    triangles.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // Skirts cover the different sample spacing at near/far tile boundaries.
  for (const side of [0, n]) for (let i = 0; i < n; i++) {
    for (const vertical of [false, true]) {
      const k = xyz.length / 3;
      for (const j of [i, i + 1]) for (const drop of [0, 18]) vertex(vertical ? side : j, vertical ? j : side, drop);
      triangles.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(triangles); geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function castle() {
  const group = new T.Group(), stone = new T.MeshStandardMaterial({ color: 0x84796b });
  group.position.set(-564, 646, 847);
  for (const [x, z, r, h] of [[0, 0, 5, 42], [-13, 7, 4, 30], [10, -12, 4, 33], [13, 8, 3, 27]]) {
    const tower = new T.Mesh(new T.CylinderGeometry(r, r + 1, h, 12), stone);
    tower.position.set(x, h / 2, z); group.add(tower);
  }
  for (const z of [-9, 7]) {
    const wall = new T.Mesh(new T.BoxGeometry(28, 26, 4), stone);
    wall.position.set(0, 13, z); group.add(wall);
  }
  return group;
}

export class Eifel {
  private readonly track: Track;
  private readonly group = new T.Group();
  private readonly surfaces: ReturnType<typeof circuitSurfaces>;
  // Offline replays may open this course for the first time after the server is gone.
  private readonly worker = new TerrainWorker();
  private readonly roads = new Map<number, T.Group>();
  private readonly ground = new Map<string, { divisions: number; group: T.Group }>();
  private readonly wanted = new Map<string, TileRequest>();
  private readonly pending = new Set<string>();
  private readonly road: EifelRoad;
  private readonly fir = fir(false);
  private readonly skyline = treelineFir();
  private readonly crown = new T.IcosahedronGeometry(1, 0);
  private readonly needles = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide });
  private readonly leaves = new T.MeshLambertMaterial({ color: 0x4e703a, flatShading: true });
  private readonly bark = new T.MeshLambertMaterial({ color: 0x554537 });
  private readonly outlines = new T.LineBasicMaterial({ color: 0x29ffef });
  private center = '';
  private lastRoad = -1;
  private readonly queue: number[] = [];

  constructor(track: Track, parent: T.Group, surfaces: ReturnType<typeof circuitSurfaces>) {
    this.track = track; this.surfaces = surfaces;
    this.road = new EifelRoad(track);
    this.group.add(castle()); parent.add(this.group);
    this.worker.onmessage = ({ data }: MessageEvent<Tile>) => {
      const id = key(data);
      this.pending.delete(id);
      if (this.wanted.get(id)?.divisions === data.divisions) {
        const old = this.ground.get(id);
        if (old) this.remove(old.group);
        const group = this.plant(data);
        this.group.add(group);
        this.ground.set(id, { divisions: data.divisions, group });
      }
      this.requestTiles();
    };
    this.worker.onerror = event => console.error('Eifel-Gelände konnte nicht erzeugt werden.', event.message);
  }

  private plant(tile: Tile) {
    const group = new T.Group(), nearby = tile.divisions === 32, trees = tile.trees;
    group.add(terrainMesh(tile, this.surfaces.sideMaterial));
    const bounds = [], n = tile.divisions;
    for (let edge = 0; edge < 4; edge++) for (let i = 0; i < n; i++) {
      const u = [i, n, n - i, 0][edge], v = [0, i, n, n - i][edge];
      bounds.push(new T.Vector3(tile.x + u * tileSize / n, tile.heights[v * (n + 1) + u] + 2, tile.z + v * tileSize / n));
    }
    const outline = new T.LineLoop(new T.BufferGeometry().setFromPoints(bounds), this.outlines);
    outline.visible = false; group.add(outline);
    const transform = new T.Object3D(), tint = new T.Color();
    const instances = (geometry: T.BufferGeometry, material: T.Material, type: 'fir' | 'trunk' | 'leaf') => {
      const list = [];
      for (let i = 0; i < trees.length; i += 6) {
        const species = trees[i + 3];
        if (type === 'fir' ? (nearby ? species === 2 : species !== 0) : type === 'trunk' ? species === 1 : species !== 2)
          list.push(i);
      }
      if (!list.length) return;
      const mesh = new T.InstancedMesh(geometry, material, list.length);
      list.forEach((i, index) => {
        const height = trees[i + 4], turn = trees[i + 5], bush = !trees[i + 3];
        transform.rotation.set(0, turn, 0);
        transform.position.set(trees[i], trees[i + 1] - 0.14, trees[i + 2]);
        if (type === 'trunk') {
          transform.position.y += 2.55 * height;
          transform.scale.set(0.35, 5.4 * height, 0.35);
        } else if (type === 'leaf') {
          transform.position.y += (bush ? 0.52 : 4.75) * height;
          transform.scale.set(bush ? 1.4 : 2.55 + 0.48 * Math.sin(turn), bush ? 0.94 : 3.65,
            bush ? 1.23 : 2.8 + 0.45 * Math.cos(turn)).multiplyScalar(height);
        } else transform.scale.setScalar(height);
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
        const shade = 0.76 + turn * 0.075;
        mesh.setColorAt(index, tint.setRGB(type === 'leaf' ? shade + 0.32 * Math.sin(turn) : shade, shade, shade * 0.87));
      });
      mesh.castShadow = nearby;
      group.add(mesh);
    };
    if (nearby) {
      instances(this.fir, this.needles, 'fir');
      instances(this.road.cube, this.bark, 'trunk');
      instances(this.crown, this.leaves, 'leaf');
    } else instances(this.skyline.geometry, this.skyline.material, 'fir');
    return group;
  }

  private requestTiles() {
    for (const [id, tile] of this.wanted) {
      if (this.pending.size >= 3) break;
      if (this.ground.get(id)?.divisions === tile.divisions || this.pending.has(id)) continue;
      this.pending.add(id);
      this.worker.postMessage(tile);
    }
  }

  update(car: Car, camera: T.Vector3, level: number, debug: boolean) {
    for (const { group } of this.ground.values()) group.children[1].visible = debug;
    const x = Math.floor(camera.x / 64) * 64, z = Math.floor(camera.z / 64) * 64;
    const center = `${x}:${z}:${level}`;
    const index = Math.floor(car.projection.s / (roadNodes * this.track.step));
    if (center !== this.center) {
      this.center = center;
      const tiles = [];
      const n = Math.ceil(radius[level] / tileSize) + 1;
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const tx = (Math.floor(x / tileSize) + i) * tileSize, tz = (Math.floor(z / tileSize) + j) * tileSize;
        const distance = Math.hypot(tx + tileSize / 2 - x - 32, tz + tileSize / 2 - z - 32);
        if (distance < radius[level] + 135)
          tiles.push({ x: tx, z: tz, size: tileSize, divisions: distance < 162 + level * 26 ? 32 : 8, distance });
      }
      this.wanted.clear();
      for (const tile of tiles.sort((a, b) => a.distance - b.distance)) this.wanted.set(key(tile), tile);
      for (const [id, tile] of this.ground) if (!this.wanted.has(id)) {
        this.remove(tile.group); this.ground.delete(id);
      }
      this.requestTiles();
      this.lastRoad = -1;
    }
    if (this.lastRoad !== index) {
      this.lastRoad = index;
      const n = Math.ceil(this.track.nodes.length / roadNodes), lead = Math.ceil(Math.abs(car.speed) / 25) + 1;
      const nearby = new Set([index, mod(index + 1, n), mod(index - 1, n)]);
      for (let i = 2; i <= lead; i++) nearby.add(mod(index + i, n));
      for (let i = 0; i < n; i++) {
        const p = this.track.node(i * roadNodes + roadNodes / 2);
        if (Math.hypot(p.x - camera.x, p.z - camera.z) < radius[level] + 128) nearby.add(i);
      }
      this.queue.length = 0;
      for (const i of nearby) if (!this.roads.has(i)) this.queue.push(i);
      for (const [i, group] of this.roads) if (!nearby.has(i)) { this.remove(group); this.roads.delete(i); }
    }
    // Collision and timing are always resident. Only the immediately adjacent road must be built synchronously.
    const budget = this.roads.has(index) ? 1 : 3;
    for (let i = 0; i < budget && this.queue.length; i++) {
      const chunk = this.queue.shift()!;
      const start = chunk * roadNodes, end = Math.min(start + roadNodes, this.track.nodes.length);
      const group = this.road.build(this.track, start, end, this.surfaces);
      this.group.add(group); this.roads.set(chunk, group);
    }
  }

  get chunks() { return `${this.roads.size} Straße · ${this.ground.size}/${this.wanted.size} Gelände`; }

  private remove(group: T.Group) {
    this.group.remove(group);
    group.traverse(object => {
      if (object instanceof T.InstancedMesh) object.dispose();
      else if (object instanceof T.Mesh || object instanceof T.Line) object.geometry.dispose();
    });
  }

  dispose() {
    this.worker.terminate();
    // The view disposes attached resources. Release shared assets even if their last tile was evicted.
    for (const resource of [this.fir, this.skyline.geometry, this.skyline.material.map, this.skyline.material,
      this.crown, this.needles, this.leaves, this.bark, this.outlines, this.road.cube, this.road.metal, this.road.white,
      this.road.red, this.road.slabs, this.road.fence.map, this.road.fence, this.road.signs.map, this.road.signs])
      resource?.dispose();
  }
}
