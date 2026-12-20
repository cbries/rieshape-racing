import * as T from 'three';
import { blend, clamp } from '../core/math.ts';
import type { Race } from '../game/race.ts';
import type { Garage } from '../rendering/garage.ts';
import { covered } from '../rendering/monaco.ts';
import type { Track } from '../track/track.ts';

export const perspectives = ['Verfolger', 'Cockpit', 'Motorhaube', 'Stoßstange', 'Übersicht', 'Streckenkamera'];
export type Presentation = 'menu' | 'grid' | 'race';

export class Director {
  index = 0;
  auto = true;
  focus = 0;
  private nextCut = 0;
  private snap = true;
  private mode = 0;
  private readonly position = new T.Vector3();
  private readonly look = new T.Vector3();
  private readonly aim = new T.Vector3();
  private readonly previousSubject = new T.Vector3();
  private readonly followDelta = new T.Vector3();
  private following = false;
  private readonly site = { x: 0, y: 0, z: 0, h: 0 };
  private siteLift = 6;
  private readonly gridTarget = { x: 0, y: 0, z: 0, h: 0 };
  private readonly obstacles: { inverse: T.Matrix4; bounds: T.Box3 }[] = [];
  private readonly ray = new T.Ray();
  private readonly localRay = new T.Ray();
  private readonly hit = new T.Vector3();
  private readonly camera: T.PerspectiveCamera;

  constructor(camera: T.PerspectiveCamera) { this.camera = camera; }
  get current() { return this.mode; }
  /** Static trackside buildings the menu orbit must stay in front of, kept as boxes in their own frame. */
  setObstacles(objects: readonly T.Object3D[], clearance = 0.8) {
    const part = new T.Box3(), matrix = new T.Matrix4();
    this.obstacles.length = 0;
    for (const object of objects) {
      object.updateWorldMatrix(true, true);
      const inverse = object.matrixWorld.clone().invert(), bounds = new T.Box3();
      object.traverse(child => {
        if (!(child instanceof T.Mesh)) return;
        const owner = child instanceof T.InstancedMesh ? child : child.geometry;
        owner.computeBoundingBox();
        if (owner.boundingBox)
          bounds.union(part.copy(owner.boundingBox).applyMatrix4(matrix.multiplyMatrices(inverse, child.matrixWorld)));
      });
      if (!bounds.isEmpty()) this.obstacles.push({ inverse, bounds: bounds.expandByScalar(clearance) });
    }
  }
  private reach(distance: number) {
    for (const { inverse, bounds } of this.obstacles) {
      this.localRay.copy(this.ray).applyMatrix4(inverse);
      if (!bounds.containsPoint(this.localRay.origin) && this.localRay.intersectBox(bounds, this.hit))
        distance = Math.min(distance, this.hit.distanceTo(this.localRay.origin));
    }
    return distance;
  }
  /** Trackside camera post: 22 m out on open circuits, right behind the barrier (or under the roof) in Monaco's streets. */
  private tvSite(track: Track, s: number, side: number) {
    if (track.id !== 'monaco') {
      track.point(s, 22 * side, this.site);
      this.siteLift = 6;
      return;
    }
    const roof = covered(track, s, 1);
    track.point(s, side * (track.railAt(s) + (roof ? -0.6 : 1.4)), this.site);
    this.siteLift = roof ? 4.2 : 6;
  }
  reset() { this.focus = 0; this.nextCut = 0; this.snap = true; this.mode = this.index; }
  cycle() {
    this.index = (this.index + 1) % perspectives.length;
    this.auto = false;
    this.snap = true;
  }
  update(race: Race, garage: Garage, dt: number, presentation: Presentation, elapsed: number, reducedMotion = false) {
    const menu = presentation !== 'race';
    const auto = !menu && (race.options.mode === 'watch' || race.spectating) && this.auto;
    if (auto && (race.clock >= this.nextCut || race.cars[this.focus].retired)) {
      this.nextCut = race.clock + 6.5;
      const active = race.order.filter(c => !c.retired);
      const subject = active.find(c => {
        const ai = race.drivers[c.id];
        return c.collision > 0 || ai.state.startsWith('pass') || ai.ttc < 1;
      }) ?? active[Math.floor(race.clock / 6.5) % Math.min(3, active.length)] ?? race.player;
      this.focus = subject.id;
      this.mode = race.clock < 1 ? 0 : [5, 0, 4, 2][Math.floor(race.clock / 6.5) % 4];
      this.tvSite(race.track, subject.projection.s + 55, Math.floor(race.clock / 6.5) % 2 ? -1 : 1);
      this.snap = true;
    } else if (!auto) {
      if (race.spectating && race.player.retired)
        race.playerSlot = race.order.find(c => !c.retired)?.id ?? race.playerSlot;
      this.focus = race.playerSlot;
      if (this.mode !== this.index || this.snap) this.tvSite(race.track, race.player.projection.s + 50, 1);
      this.mode = this.index;
    }
    const car = race.cars[this.focus], view = garage.views[car.id], { x, y, z } = view.root.position;
    const h = view.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
    const speed = clamp(Math.abs(car.speed) / 57, 0, 1);
    const pace = reducedMotion ? 0 : speed * (2 - speed);
    const slope = race.track.id === 'nordschleife' || race.track.id === 'monaco' ? -Math.tan(view.root.rotation.x) : 0;
    this.aim.set(x + fx * 7, y + 1.15 + 7 * slope, z + fz * 7);
    const mode = this.mode;
    garage.showAll(race.cars);
    const wideGrid = presentation === 'grid' && this.camera.aspect >= 1.35;
    if (presentation === 'grid') {
      const surveyed = race.track.id === 'nordschleife';
      race.track.point(surveyed ? 4 : wideGrid ? -0.75 : 2, wideGrid ? (surveyed ? 6 : 8.7) : 2.4, this.site);
      race.track.point(-13, wideGrid ? -0.8 : -1.6, this.gridTarget);
      this.position.set(this.site.x, this.site.y + (wideGrid ? 2.65 : 3.3), this.site.z);
      this.aim.set(this.gridTarget.x, this.gridTarget.y + (wideGrid ? 2.35 : 2.05), this.gridTarget.z);
    } else if (menu) {
      const orbit = h + Math.PI + 0.6 + Math.sin(elapsed * 0.28) * 0.79;
      this.ray.origin.set(x, y + 3.8, z);
      this.ray.direction.set(Math.sin(orbit), 0, Math.cos(orbit));
      this.ray.at(this.reach(10), this.position);
      const shift = this.camera.aspect > 1.35 ? 4.7 : 0;
      this.aim.set(x + fx * 1.5 + fz * shift, y + 1.2, z + fz * 1.5 - fx * shift);
    } else if (mode === 0) {
      this.position.set(x - fx * 7.5 + car.yaw * fz * 1.2, y + 3.5 - 1.05 * pace - 7.5 * slope, z - fz * 7.5 - car.yaw * fx * 1.2);
    } else if (mode >= 1 && mode <= 3) {
      const distance = [0, 0.07, 0.9, 2.15][mode], height = [0, 1.25, 0.94, 0.53][mode];
      this.position.set(x + fx * distance, y + height + distance * slope, z + fz * distance);
      this.aim.set(x + fx * 35, y + height + 0.05 + 35 * slope, z + fz * 35);
      if (mode === 1) view.roof.visible = false;
    } else if (mode === 4) {
      this.position.set(x - 20, y + 49, z - 22); this.aim.set(x, y, z);
    } else {
      if (Math.hypot(x - this.site.x, z - this.site.z) > 85)
        this.tvSite(race.track, car.projection.s + 45, 1);
      this.position.set(this.site.x, this.site.y + this.siteLift, this.site.z);
      this.aim.set(x + fx * 1.5, y + 1, z + fz * 1.5);
    }
    const following = !menu && mode === 0;
    if (following && this.following && !this.snap) {
      // Smooth the chase offset without accumulating a speed-dependent distance behind the car.
      this.followDelta.subVectors(view.root.position, this.previousSubject);
      if (this.followDelta.lengthSq() > 64) this.snap = true;
      else { this.camera.position.add(this.followDelta); this.look.add(this.followDelta); }
    }
    this.following = following;
    this.previousSubject.copy(view.root.position);
    const smooth = this.snap || (!menu && mode >= 1 && mode <= 3) ? 1 : blend(menu ? 2 : 6, dt);
    this.camera.position.lerp(this.position, smooth); this.look.lerp(this.aim, smooth);
    this.camera.lookAt(this.look);
    if (wideGrid) this.camera.rotateZ(-0.066);
    const fov = presentation === 'grid' ? Math.max(51, T.MathUtils.radToDeg(2 * Math.atan((wideGrid ? 0.75 : 0.62) / this.camera.aspect))) :
      menu ? 46 : mode === 5 ? 43 : mode === 4 ? 63 + speed * 11 : 63 + pace * 13;
    const next = T.MathUtils.lerp(this.camera.fov, fov, this.snap ? 1 : blend(5, dt));
    if (Math.abs(next - this.camera.fov) > 0.025) { this.camera.fov = next; this.camera.updateProjectionMatrix(); }
    this.snap = false;
  }
}
