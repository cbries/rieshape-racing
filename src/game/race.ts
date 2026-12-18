import { Driver, Neighbors } from '../ai/driver.ts';
import type { Difficulty } from '../ai/driver.ts';
import { mod, random } from '../core/math.ts';
import { collide, integrate, projectSurface, STEP } from '../physics/physics.ts';
import { gridSlot, Track } from '../track/track.ts';
import { aliases, createCar, liveries } from '../vehicles/car.ts';
import type { Car, Controls } from '../vehicles/car.ts';
import { wetGrip } from './rules.ts';
import type { Environment } from './rules.ts';

export type Mode = 'race' | 'time' | 'practice' | 'watch';
export interface RaceOptions {
  mode: Mode; opponents: number; laps: number; difficulty: Difficulty; seed: number; color: number;
  environment?: Environment; contact?: boolean; qualify?: boolean;
}
export const defaultOptions: RaceOptions = { mode: 'race', opponents: 7, laps: 3, difficulty: 'Professional', seed: 1, color: 0 };

export class Race {
  readonly track: Track;
  readonly options: RaceOptions;
  readonly grip: number;
  readonly cars: Car[] = [];
  readonly avatars: (string | null)[] = [];
  readonly drivers: Driver[] = [];
  readonly order: Car[] = [];
  readonly neighbors = new Neighbors();
  readonly stats = { collisions: 0, offTrack: 0, recoveries: 0, invalidLaps: 0, totalLaps: 0, lapSeconds: 0 };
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
  private readonly retired = new Set<number>();
  private readonly checkpoints: number;
  private readonly scratch = { x: 0, y: 0, z: 0, h: 0 };

  constructor(track: Track, options: RaceOptions, countdown = 3) {
    this.track = track; this.options = options; this.countdownTicks = Math.round(countdown / STEP);
    this.grip = wetGrip(options.environment);
    this.autoplay = options.mode === 'watch';
    this.laps = options.mode === 'practice' ? Infinity : options.laps;
    this.checkpoints = Math.ceil(track.length / 9);
    const count = options.mode === 'watch' ? 8 : options.mode === 'time' ? 1 : 1 + options.opponents;
    const rng = random(options.seed);
    for (let id = 0; id < count; id++) {
      const { s, lateral } = gridSlot(id, count);
      const color = id === 0 ? options.color : (id + options.color) % liveries.length;
      const car = createCar(id, liveries[color][1], options.mode === 'watch' && !id ? 'N. Cruz' : aliases[id] ?? `KI ${id + 1}`,
        track.point(s, lateral, this.scratch));
      car.projection.index = track.at(s).s / track.step | 0;
      projectSurface(car, track);
      car.progress = s;
      this.cars.push(car);
      this.drivers.push(new Driver(track, options.difficulty, random(Math.floor(rng() * 4294967296)), lateral));
      this.order.push(car);
      this.splits.push(new Float64Array(this.checkpoints * 2));
      this.splitTags.push(new Int32Array(this.checkpoints * 2).fill(-1));
    }
  }

  get countdown() { return this.countdownTicks * STEP; }
  get player() { return this.cars[this.playerSlot]; }
  get allFinished() { return this.cars.every(car => this.retired.has(car.id) || Number.isFinite(car.finish)); }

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
        if (this.retired.has(car.id)) continue;
        if (!onlineControls?.has(car.id) && (car.id || this.autoplay || onlineControls || Number.isFinite(car.finish))) {
          const driver = this.drivers[car.id];
          driver.decide(car, this.neighbors, STEP * 8);
          if (driver.needsRecovery) this.reset(car);
        }
      }
    }
    for (const car of this.cars) {
      if (this.retired.has(car.id)) continue;
      const online = onlineControls?.get(car.id);
      if (online && !Number.isFinite(car.finish)) Object.assign(car.input, online);
      else if (car.id || this.autoplay || Number.isFinite(car.finish) || onlineControls) this.drivers[car.id].control(car, STEP);
      else if (input) Object.assign(car.input, input);
    }
    const physicsStart = this.profile ? performance.now() : 0;
    if (this.profile) this.aiMs += physicsStart - start;
    for (const car of this.cars) {
      if (this.retired.has(car.id)) continue;
      const old = car.projection.s, surface = car.surface;
      if (integrate(car, this.track, STEP, this.grip)) this.stats.collisions++;
      if (surface === 'asphalt' && car.surface !== 'asphalt') { car.offTrack++; this.stats.offTrack++; }
      car.offTime = car.surface === 'asphalt' ? 0 : car.offTime + STEP;
      if (!Number.isFinite(car.finish)) this.advance(car, old);
    }
    if (this.options.contact !== false) for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) {
      const a = this.cars[i], b = this.cars[j];
      if (this.retired.has(a.id) || this.retired.has(b.id)) continue;
      if (Math.abs(a.x - b.x) < 4.7 && Math.abs(a.z - b.z) < 4.7 && collide(a, b)) this.stats.collisions++;
    }
    if (this.ticks % 8 === 0) this.sort();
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
    this.retired.add(slot);
    car.finish = Infinity;
    car.speed = car.vx = car.vz = car.yaw = 0;
  }

  private advance(car: Car, oldS: number) {
    const length = this.track.length;
    const moved = mod(car.projection.s - oldS + length / 2, length) - length / 2;
    const before = car.progress;
    car.progress += moved;
    car.distanceOnLap += moved;
    const splitLength = length / this.checkpoints;
    const split = Math.floor(car.progress / splitLength);
    if (split >= 0 && Math.floor(before / splitLength) < split) {
      const index = mod(split, this.checkpoints * 2);
      const at = this.clock - STEP * ((car.progress - split * splitLength) / moved);
      if (this.splitTags[car.id][index] < split) {
        this.splitTags[car.id][index] = split;
        this.splits[car.id][index] = at;
      }
    }
    const nextLine = car.lapStart < 0 ? 0 : (car.laps + 1) * length;
    if (before >= nextLine || car.progress < nextLine || moved <= 0) return;
    const crossing = this.clock - STEP * (car.progress - nextLine) / moved;
    if (car.lapStart < 0) { car.lapStart = crossing; car.distanceOnLap = car.progress; return; }
    if (car.distanceOnLap < length * 0.985 || car.distanceOnLap > length * 1.015) this.stats.invalidLaps++;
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
    for (const candidate of [0, -4.5, 4.5]) {
      this.track.point(s, candidate, this.scratch);
      lane = candidate;
      if (this.cars.every(other => other === car || Math.hypot(other.x - this.scratch.x, other.z - this.scratch.z) > 5)) break;
    }
    Object.assign(car, this.track.point(s, lane, this.scratch));
    Object.assign(car.prev, this.scratch);
    car.prevWheel = car.wheel;
    car.vx = car.vz = car.yaw = car.steer = car.speed = car.slip = car.offTime = 0;
    car.resets++; this.stats.recoveries++;
    this.drivers[car.id].recovered();
    projectSurface(car, this.track);
  }
}
