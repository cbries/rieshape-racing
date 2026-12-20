import { Driver, Neighbors } from '../ai/driver.ts';
import type { Difficulty } from '../ai/driver.ts';
import { clamp, mod, random } from '../core/math.ts';
import { collide, integrate, paved, projectSurface, STEP } from '../physics/physics.ts';
import { gridSlot, Track } from '../track/track.ts';
import { aliases, createCar, liveries } from '../vehicles/car.ts';
import type { Car, Controls } from '../vehicles/car.ts';
import { shower, wetGrip } from './rules.ts';
import type { Environment } from './rules.ts';
import type { LapGhost } from './ghost.ts';

export type Mode = 'race' | 'time' | 'practice' | 'watch';
export interface RaceOptions {
  mode: Mode; opponents: number; laps: number; difficulty: Difficulty; seed: number; color: number;
  environment?: Environment; contact?: boolean; qualify?: boolean; challenge?: boolean;
}
export const defaultOptions: RaceOptions = { mode: 'race', opponents: 7, laps: 3, difficulty: 'Professional', seed: 1, color: 0 };

export class Race {
  readonly track: Track;
  readonly options: RaceOptions;
  ghost?: LapGhost;
  readonly cars: Car[] = [];
  readonly avatars: (string | null)[] = [];
  readonly drivers: Driver[] = [];
  readonly order: Car[] = [];
  readonly neighbors = new Neighbors();
  readonly stats = { collisions: 0, offTrack: 0, recoveries: 0, missedCheckpoints: 0, invalidLaps: 0, totalLaps: 0, lapSeconds: 0 };
  clock = 0;
  playerSlot = 0;
  spectating = false;
  ticks = 0;
  autoplay: boolean;
  assisted = false;
  finished = false;
  physicsMs = 0;
  aiMs = 0;
  profile = false;
  private countdownTicks = 0;
  private readonly laps: number;
  private readonly splits: Float64Array[] = [];
  private readonly splitTags: Int32Array[] = [];
  private readonly checkpoints: number;
  private readonly nextGate: number[] = [];
  private readonly invalid = new Set<number>();
  private readonly traffic: Car[] = [];
  private readonly scratch = { x: 0, y: 0, z: 0, h: 0 };

  constructor(track: Track, options: RaceOptions, countdown = 3) {
    this.track = track; this.options = options; this.countdownTicks = Math.round(countdown / STEP);
    this.autoplay = options.mode === 'watch';
    this.laps = options.mode === 'practice' ? Infinity : options.laps;
    this.checkpoints = track.checkpoints;
    const count = options.mode === 'watch' ? 8 : options.mode === 'time' ? 1 : 1 + options.opponents;
    const rng = random(options.seed);
    for (let id = 0; id < count; id++) {
      const { s, lateral } = gridSlot(id, count, track);
      const color = id === 0 ? options.color : (id + options.color) % liveries.length;
      const car = createCar(id, liveries[color][1], options.mode === 'watch' && !id ? 'N. Cruz' : aliases[id] ?? `KI ${id + 1}`,
        track.point(s, lateral, this.scratch));
      car.projection.index = track.at(s).s / track.step | 0;
      if (track.id === 'monaco') car.projection.s = mod(s, track.length);
      projectSurface(car, track);
      car.progress = track.id === 'nordschleife' || track.id === 'monaco' ? car.projection.s - track.length : s;
      this.nextGate.push(0);
      this.cars.push(car);
      this.drivers.push(new Driver(track, options.difficulty, random(Math.floor(rng() * 4294967296)), lateral));
      this.order.push(car);
      this.splits.push(new Float64Array(this.checkpoints * 2));
      this.splitTags.push(new Int32Array(this.checkpoints * 2).fill(-1));
    }
  }

  get countdown() { return this.countdownTicks * STEP; }
  get grip() { return wetGrip(this.options.environment); }
  get player() { return this.cars[this.playerSlot]; }
  get allFinished() { return this.cars.every(car => car.retired || Number.isFinite(car.finish)); }

  gripAt(s: number, clock = this.clock) {
    return this.track.id === 'nordschleife' && this.options.environment === 'Rain'
      ? 1 - 0.26 * shower(s, this.track.length, clock) : this.grip;
  }

  private slipstream(car: Car) {
    car.draft = 0;
    if (car.speed < 25) return;
    this.neighbors.near(car, this.traffic);
    for (const other of this.traffic) {
      const gap = mod(other.projection.s - car.projection.s, this.track.length);
      if (gap < 4 || gap > 34 || other.speed < 25) continue;
      const overlap = clamp(1 - Math.abs(other.projection.lateral - car.projection.lateral) / 2.5, 0, 1);
      car.draft = Math.max(car.draft, 0.22 * (1 - gap / 34) * overlap);
    }
  }

  gap(leader: Car, follower: Car): number | undefined {
    if (Number.isFinite(leader.finish) && Number.isFinite(follower.finish)) return follower.finish - leader.finish;
    const distance = this.track.length / this.checkpoints;
    const checkpoint = Math.floor(follower.progress / distance);
    if (checkpoint < 0 || leader.progress - follower.progress >= 1.9 * this.track.length) return undefined;
    const index = mod(checkpoint, this.checkpoints * 2);
    if (this.splitTags[leader.id][index] !== checkpoint || this.splitTags[follower.id][index] !== checkpoint) return undefined;
    const a = this.splits[leader.id][index], b = this.splits[follower.id][index];
    return a > 0 && b >= a ? b - a : undefined;
  }

  step(input?: Controls, onlineControls?: ReadonlyMap<number, Controls>) {
    if (this.finished) return;
    if (this.countdownTicks > 0) { this.countdownTicks--; return; }
    this.clock = ++this.ticks * STEP;
    const start = this.profile ? performance.now() : 0;
    if (this.ticks % 8 === 1) {
      this.neighbors.rebuild(this.cars);
      for (const car of this.cars) {
        if (car.retired) continue;
        if (this.track.id === 'nordschleife') this.slipstream(car);
        if (!onlineControls?.has(car.id) && (car.id || this.autoplay || onlineControls || Number.isFinite(car.finish))) {
          const driver = this.drivers[car.id];
          driver.decide(car, this.neighbors, STEP * 8, this.gripAt(car.projection.s));
          if (driver.needsRecovery) this.reset(car);
        }
      }
    }
    for (const car of this.cars) {
      if (car.retired) continue;
      const online = onlineControls?.get(car.id);
      if (online && !Number.isFinite(car.finish)) Object.assign(car.input, online);
      else if (car.id || this.autoplay || Number.isFinite(car.finish) || onlineControls) this.drivers[car.id].control(car, STEP);
      else if (input) Object.assign(car.input, input);
    }
    const physicsStart = this.profile ? performance.now() : 0;
    if (this.profile) this.aiMs += physicsStart - start;
    for (const car of this.cars) {
      if (car.retired) continue;
      const old = car.projection.s, surface = car.surface;
      if (integrate(car, this.track, STEP, this.gripAt(old))) this.stats.collisions++;
      if (paved(surface) && !paved(car.surface)) { car.offTrack++; this.stats.offTrack++; }
      car.offTime = paved(car.surface) ? 0 : car.offTime + STEP;
      if (!Number.isFinite(car.finish)) this.advance(car, old);
    }
    if (this.options.contact !== false) for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) {
      const a = this.cars[i], b = this.cars[j];
      if (a.retired || b.retired) continue;
      if (Math.abs(a.x - b.x) < 4.7 && Math.abs(a.z - b.z) < 4.7 && collide(a, b)) this.stats.collisions++;
    }
    if (this.ticks % 8 === 0) this.sort();
    if (!this.assisted) this.ghost?.capture(this.player, this.clock);
    this.finished = onlineControls || this.options.mode === 'watch' ? this.allFinished : Number.isFinite(this.player.finish);
    if (this.finished) this.finalize();
    if (this.profile) this.physicsMs += performance.now() - physicsStart;
  }

  applyRemoteTiming(countdown: number, clock: number, finished: boolean) {
    this.countdownTicks = Math.round(countdown / STEP);
    this.clock = clock;
    this.finished = finished;
  }

  finalize() {
    this.finished = true;
    this.sort();
  }

  private sort() {
    this.order.sort((a, b) => (this.options.qualify ? a.best - b.best : a.finish - b.finish) ||
      b.progress - a.progress || a.id - b.id);
  }

  withdraw(slot: number) {
    const car = this.cars[slot];
    car.retired = true;
    car.finish = Infinity;
    car.speed = car.vx = car.vz = car.yaw = 0;
  }

  private advance(car: Car, oldS: number) {
    const length = this.track.length;
    const before = car.progress;
    const guarded = this.track.id === 'nordschleife' || this.track.id === 'monaco';
    const moved = mod(car.projection.s - (guarded ? before : oldS) + length / 2, length) - length / 2;
    // Allow contact separation while rejecting jumps to nearby, unrelated road segments.
    if (guarded && Math.abs(moved) > (this.track.id === 'monaco' ? 4 : 3)) {
      this.stats.missedCheckpoints++;
      this.invalid.add(car.id);
      car.projection.s = mod(before, length);
      car.projection.index = Math.floor(car.projection.s / this.track.step);
      this.reset(car);
      return;
    }
    car.progress += moved;
    car.distanceOnLap += moved;
    const splitLength = length / this.checkpoints;
    const split = Math.floor(car.progress * this.checkpoints / length);
    if (split >= 0 && Math.floor(before * this.checkpoints / length) < split) {
      const index = mod(split, this.checkpoints * 2);
      const at = this.clock - STEP * ((car.progress - split * splitLength) / moved);
      if (guarded && split >= this.nextGate[car.id]) {
        if (split !== this.nextGate[car.id]) {
          this.stats.missedCheckpoints++;
          this.invalid.add(car.id);
        }
        this.nextGate[car.id] = split + 1;
        const gate = split % this.checkpoints;
        if (gate === 0 || gate === Math.round(this.checkpoints / 3) || gate === Math.round(2 * this.checkpoints / 3)) {
          car.sector = split ? (gate ? Math.round(3 * gate / this.checkpoints) : 3) : 0;
          car.sectorTime = split ? at - car.sectorStart : 0;
          car.sectorStart = at;
        }
      }
      if (this.splitTags[car.id][index] < split) {
        this.splitTags[car.id][index] = split;
        this.splits[car.id][index] = at;
      }
    }
    if (guarded && moved > 0 && car.lapStart >= 0) {
      // Only the next uncredited boundary counts, even after reversing through a split.
      const next = this.track.sections[car.section + 1];
      const boundary = car.laps * length + (next?.s ?? length);
      if (before < boundary && car.progress >= boundary) {
        const at = this.clock - STEP * (car.progress - boundary) / moved;
        car.sectionTime = at - car.sectionStart;
        car.sectionStart = at;
        car.section = next ? car.section + 1 : 0;
      }
    }
    const nextLine = car.lapStart < 0 ? 0 : (car.laps + 1) * length;
    if (before >= nextLine || car.progress < nextLine || moved <= 0) return;
    const crossing = this.clock - STEP * (car.progress - nextLine) / moved;
    if (car.lapStart < 0) {
      car.sectionStart = car.lapStart = crossing;
      car.distanceOnLap = car.progress;
      return;
    }
    if (this.invalid.delete(car.id) || car.distanceOnLap < length * 0.985 || car.distanceOnLap > length * 1.015) {
      this.stats.invalidLaps++;
      if (guarded) {
        car.progress -= length;
        this.nextGate[car.id] = car.laps * this.checkpoints + 1;
        this.splitTags[car.id].fill(-1);
        car.sector = car.sectorTime = car.section = car.sectionTime = 0;
        car.sectorStart = car.sectionStart = car.lapStart = crossing;
        car.distanceOnLap = car.progress - car.laps * length;
        return;
      }
    }
    car.laps++;
    car.last = crossing - car.lapStart;
    car.best = Math.min(car.best, car.last);
    this.stats.lapSeconds += car.last; this.stats.totalLaps++;
    car.lapStart = crossing;
    car.distanceOnLap = car.progress - nextLine;
    if (car.laps >= this.laps) car.finish = crossing;
  }

  reset(car = this.player) {
    // Keep credited distance; no recovery can move a car through a timing gate.
    const s = car.projection.s;
    let lane = 0;
    const room = Math.min(4.5, this.track.at(s).width - 1.15);
    for (const candidate of [0, -room, room]) {
      this.track.point(s, candidate, this.scratch);
      lane = candidate;
      if (this.cars.every(other => other === car || other.retired || Math.hypot(other.x - this.scratch.x, other.z - this.scratch.z) > 5)) break;
    }
    Object.assign(car, this.track.point(s, lane, this.scratch));
    Object.assign(car.prev, this.scratch);
    car.prevWheel = car.wheel;
    car.vx = car.vz = car.yaw = car.steer = car.speed = car.slip = car.offTime = 0;
    car.vy = car.air = car.compression = car.draft = 0;
    car.resets++; this.stats.recoveries++;
    this.drivers[car.id].recovered();
    projectSurface(car, this.track);
  }
}
