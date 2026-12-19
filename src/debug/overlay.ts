import * as T from 'three';
import type { Race } from '../game/race.ts';
import type { Track } from '../track/track.ts';
import { maxCars } from '../vehicles/car.ts';

export const layers = ['Ideallinie', 'Wegpunkte', 'Look-ahead', 'Bremszonen', 'Fahrzeugziele', 'Kollisionsprognosen',
  'Mittellinie', 'Leitplanken', 'Checkpoints', 'Terrain-Chunks'] as const;
export class Overlay {
  readonly root = new T.Group();
  readonly enabled = [true, false, true, true, false, true, false, false, false, false];
  private readonly items: T.Object3D[] = [];
  private readonly arrays = Array.from({ length: 3 }, () => new Float32Array(maxCars * 6));
  private readonly track: Track;
  constructor(track: Track) {
    this.track = track;
    const path = [], points = [], brake = [];
    const a = { x: 0, y: 0, z: 0, h: 0 }, b = { ...a };
    for (const [i, p] of track.nodes.entries()) {
      track.point(p.s, p.ideal, a); path.push(new T.Vector3(a.x, a.y + 0.16, a.z));
      if (i % 3 === 0) points.push(new T.Vector3(p.x, p.y + 0.24, p.z));
      if (p.braking) {
        track.point(p.s, -p.width * 0.8, a); track.point(p.s + track.step, -p.width * 0.8, b);
        brake.push(new T.Vector3(a.x, a.y + 0.16, a.z), new T.Vector3(b.x, b.y + 0.16, b.z));
      }
    }
    const line = new T.LineLoop(new T.BufferGeometry().setFromPoints(path), new T.LineBasicMaterial({ color: 0xc3ff50 }));
    const way = new T.Points(new T.BufferGeometry().setFromPoints(points), new T.PointsMaterial({ size: 0.55, color: 0x8feeff }));
    const slow = new T.LineSegments(new T.BufferGeometry().setFromPoints(brake), new T.LineBasicMaterial({ color: 0xff783b }));
    const dynamic = this.arrays.map((data, i) => {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(data, 3).setUsage(T.DynamicDrawUsage));
      const m = new T.LineSegments(geo, new T.LineBasicMaterial({ color: [0x33e8ff, 0xf1ff6e, 0xff4668][i] }));
      m.frustumCulled = false; return m;
    });
    const center = new T.LineLoop(new T.BufferGeometry().setFromPoints(track.nodes.map(p =>
      new T.Vector3(p.x, p.y + 0.12, p.z))), new T.LineBasicMaterial({ color: 0x46dbff }));
    const rails = new T.Group();
    for (const side of [-1, 1]) rails.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(track.nodes.map(p => {
      track.point(p.s, p.rail * side, a);
      return new T.Vector3(a.x, a.y + 1, a.z);
    })), new T.LineBasicMaterial({ color: 0xff4056 })));
    const gates = [];
    for (let i = 0; i < track.checkpoints; i++) {
      const s = i * track.length / track.checkpoints;
      for (const side of [-1, 1]) {
        track.point(s, side * track.at(s).width, a);
        gates.push(new T.Vector3(a.x, a.y + 0.1, a.z));
      }
    }
    const markers = new T.LineSegments(new T.BufferGeometry().setFromPoints(gates), new T.LineBasicMaterial({ color: 0xffbb3c }));
    this.items.push(line, way, dynamic[0], slow, dynamic[1], dynamic[2], center, rails, markers);
    this.root.add(...this.items); this.root.visible = false;
  }
  update(race: Race, visible: boolean) {
    this.root.visible = visible;
    if (!visible) return;
    this.items.forEach((item, i) => { item.visible = this.enabled[i]; });
    for (let k = 0; k < this.arrays.length; k++) {
      const mesh = this.items[[2, 4, 5][k]];
      if (!(mesh instanceof T.LineSegments) || !mesh.visible) continue;
      const data = this.arrays[k];
      let n = 0;
      for (const c of race.cars) {
        if (!c.id && !race.autoplay) continue;
        const ai = race.drivers[c.id], threat = ai.threat;
        if (k === 2 && (!threat || ai.ttc > 2.4)) continue;
        const p = k === 0 ? ai.look : k === 1 ? ai.goal : threat;
        if (!p) continue;
        const t = k === 2 && threat ? ai.ttc : 0;
        data[n++] = c.x; data[n++] = c.y + 0.65; data[n++] = c.z;
        data[n++] = p.x + (k === 2 && threat ? threat.vx * t : 0);
        data[n++] = p.y + 0.65; data[n++] = p.z + (k === 2 && threat ? threat.vz * t : 0);
      }
      mesh.geometry.setDrawRange(0, n / 3);
      mesh.geometry.getAttribute('position').needsUpdate = true;
    }
  }
  get length() { return this.track.length; }
  get chunks() { return this.root.visible && this.enabled[layers.indexOf('Terrain-Chunks')]; }
}
