import { angle, blend, clamp, lerp, mod } from '../core/math.ts';
import { Race, defaultOptions } from '../game/race.ts';
import { integrate, STEP } from '../physics/physics.ts';
import type { Track } from '../track/track.ts';
import { controls } from '../vehicles/car.ts';
import type { Car, Controls, Pose } from '../vehicles/car.ts';
import { restoreCar } from './protocol.ts';
import type { ClientMessage, Grid, Snapshot, SnapshotCar } from './protocol.ts';

type Frame = { state: Snapshot; at: number };
const neutral = controls();
const emptyPose = (): Pose => ({ x: 0, y: 0, z: 0, h: 0 });

export class RemoteRace {
  readonly race: Race;
  readonly id: string;
  readonly grid: Grid;
  gaps?: Snapshot['gaps'];
  private readonly frames: Frame[] = [];
  private readonly pending: { seq: number; input: Controls }[] = [];
  private predicted: Car | undefined;
  private readonly road = emptyPose();
  private correction = emptyPose();
  private remainder = 0;
  private sendIn = 0;
  private renderTick = 0;
  private jitter = 0;

  constructor(track: Track, grid: Grid) {
    if (track.id !== (grid.track ?? 'ridge')) throw new Error('Startaufstellung und Strecke stimmen nicht überein.');
    this.id = grid.id; this.grid = grid;
    this.race = new Race(track, { ...defaultOptions, mode: grid.stage === 'warmup' || grid.stage === 'training' ? 'practice' : 'race',
      opponents: grid.count - 1, laps: grid.laps, seed: grid.seed,
      environment: grid.environment, contact: grid.contact }, grid.stage && grid.stage !== 'race' ? 1 : 4);
    this.race.playerSlot = grid.slot;
    this.race.spectating = grid.watching;
    this.race.avatars.push(...grid.avatars ?? []);
  }

  resync() {
    this.frames.length = this.pending.length = 0;
    this.predicted = undefined;
    this.gaps = undefined;
    this.remainder = this.sendIn = this.renderTick = this.jitter = 0;
    this.correction = emptyPose();
  }

  receive(state: Snapshot, at: number) {
    if (state.id !== this.id || state.cars.length !== this.race.cars.length) return;
    const last = this.frames.at(-1);
    if (last && state.tick <= last.state.tick) return;
    if (last && at - last.at > 500) this.resync();
    else if (last) {
      const variation = Math.abs((at - last.at) - (state.tick - last.state.tick) * STEP * 1000);
      this.jitter += (variation - this.jitter) / 8;
    }
    this.frames.push({ state, at });
    this.gaps = state.gaps;
    if (this.frames.length > 32) this.frames.shift();
    this.race.applyRemoteTiming(state.countdown, state.clock, state.finished);
    this.race.order.splice(0, this.race.order.length, ...state.order.map(slot => this.race.cars[slot]));
    if (this.race.spectating) {
      if (state.finished) this.present(at, 0, false, () => neutral, () => 0, 20);
      return;
    }
    const predicted = restoreCar(state.cars[this.race.playerSlot]);
    while (this.pending.length && this.pending[0].seq <= state.ack) this.pending.shift();
    if (state.countdown > 0 || state.finished || Number.isFinite(predicted.finish)) this.pending.length = 0;
    let clock = state.clock;
    for (const { input } of this.pending) {
      predicted.input = input;
      integrate(predicted, this.race.track, STEP, this.race.gripAt(predicted.projection.s, clock += STEP));
    }
    const current = this.race.player;
    const offset = Math.hypot(current.x - predicted.x, current.z - predicted.z);
    const dh = angle(current.h - predicted.h);
    this.correction = this.predicted && !state.finished && offset < 4 && Math.abs(dh) < 0.6
      ? { x: current.x - predicted.x, y: current.y - predicted.y, z: current.z - predicted.z, h: dh }
      : emptyPose();
    this.predicted = predicted;
    if (state.finished) this.present(at, 0, false, () => neutral, () => 0, 20);
  }

  present(now: number, dt: number, connected: boolean, sample: (car: Car) => Controls,
    send: (msg: Omit<Extract<ClientMessage, { type: 'input' }>, 'seq'>) => number, snapshotHz: number) {
    const latest = this.frames.at(-1);
    if (!latest) return;
    const { state, at } = latest;
    const fresh = connected && now - at < 350 && !state.finished;
    if (fresh && this.predicted) {
      this.remainder = Math.min(this.remainder + dt, 8 * STEP);
      while (this.remainder >= STEP) {
        this.remainder -= STEP;
        const input = { ...sample(this.predicted) };
        let seq = this.pending.at(-1)?.seq ?? state.ack;
        if (--this.sendIn <= 0) {
          seq = send({ type: 'input', id: this.id, controls: input }) || seq;
          this.sendIn = 3;
        }
        if (state.countdown === 0 && !Number.isFinite(this.predicted.finish) && this.pending.length < 60) {
          this.pending.push({ seq, input });
          this.predicted.input = input;
          integrate(this.predicted, this.race.track, STEP, this.race.gripAt(this.predicted.projection.s,
            state.clock + this.pending.length * STEP));
        }
      }
    } else this.remainder = 0;

    const delay = clamp(2000 / snapshotHz + 2.5 * this.jitter, 70, 200);
    const extra = fresh ? clamp((now - at - delay) / (1000 * STEP), 0, 9) : 0;
    this.renderTick = state.finished ? state.tick : Math.max(this.renderTick,
      Math.min(state.tick + extra, state.tick + (now - at - delay) / (1000 * STEP)));
    let b = this.frames.findIndex(frame => frame.state.tick >= this.renderTick);
    if (b < 0) b = this.frames.length - 1;
    const earlier = this.frames[Math.max(0, b - 1)].state, later = this.frames[b].state;
    const t = later.tick > earlier.tick ? clamp((this.renderTick - earlier.tick) / (later.tick - earlier.tick), 0, 1) : 0;
    const correction = this.correction;
    const weight = 1 - blend(16, dt);
    correction.x *= weight; correction.y *= weight; correction.z *= weight; correction.h *= weight;
    for (const car of this.race.cars) {
      const slot = car.id;
      if (this.predicted && slot === this.race.playerSlot && !state.finished) {
        this.paint(car, this.predicted, this.predicted.x + correction.x, this.predicted.y + correction.y,
          this.predicted.z + correction.z, this.predicted.h + correction.h, this.predicted.wheel);
      } else this.interpolate(car, earlier.cars[slot], later.cars[slot], t,
        fresh ? clamp((this.renderTick - later.tick) * STEP, 0, 0.075) : 0);
    }
  }

  presentReplay(earlier: Snapshot, later: Snapshot, t: number) {
    const metadata = t < 1 ? earlier : later;
    this.race.applyRemoteTiming(lerp(earlier.countdown, later.countdown, t), lerp(earlier.clock, later.clock, t), metadata.finished);
    this.race.order.splice(0, this.race.order.length, ...metadata.order.map(slot => this.race.cars[slot]));
    for (const car of this.race.cars) this.interpolate(car, earlier.cars[car.id], later.cars[car.id], t, 0, metadata.cars[car.id]);
  }

  private interpolate(car: Car, prev: SnapshotCar, next: SnapshotCar, t: number, coast: number, metadata = next) {
    if (prev.resets !== next.resets) prev = next = metadata;
    this.paint(car, metadata, lerp(prev.x, next.x, t) + next.vx * coast, lerp(prev.y, next.y, t),
      lerp(prev.z, next.z, t) + next.vz * coast, prev.h + angle(next.h - prev.h) * t + next.yaw * coast,
      prev.wheel + angle(next.wheel - prev.wheel) * t + next.speed * coast / 0.34);
    const track = this.race.track;
    if (track.id === 'nordschleife') {
      const delta = mod(next.projection.s - prev.projection.s + track.length / 2, track.length) - track.length / 2;
      const s = mod(prev.projection.s + delta * t + next.speed * coast, track.length);
      const lateral = lerp(prev.projection.lateral, next.projection.lateral, t);
      const ground = track.point(s, lateral, this.road);
      car.projection = { s, lateral, y: ground.y, index: Math.floor(s / track.step) };
      car.prev.x = car.x = ground.x;
      car.prev.z = car.z = ground.z;
      car.prev.y = car.y = car.air ? Math.max(car.y, ground.y) : ground.y;
      car.surface = track.surfaceAt(lateral, s);
    }
  }

  private paint(target: Car, data: SnapshotCar | Car, x: number, y: number, z: number, h: number, wheel: number) {
    const prev = target.prev;
    Object.assign(target, data, { prev, x, y, z, h, wheel, prevWheel: wheel,
      best: data.best ?? Infinity, finish: data.finish ?? Infinity });
    Object.assign(prev, { x, y, z, h });
  }
}
