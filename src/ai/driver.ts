import { angle, blend, clamp, mod } from '../core/math.ts';
import { steeringLimit, WHEELBASE } from '../physics/physics.ts';
import type { Track } from '../track/track.ts';
import type { Car } from '../vehicles/car.ts';

export type Difficulty = 'Rookie' | 'Professional' | 'Expert';
export type Intent = 'race' | 'brake' | 'corner' | 'accelerate' | 'follow' | 'pass-left' | 'pass-right'
  | 'defend' | 'avoid' | 'return' | 'recover' | 'unstick';
const pace = { Rookie: 0.79, Professional: 0.9, Expert: 0.98 };

export class Neighbors {
  private readonly cells = new Map<number, Car[]>();
  private readonly used: Car[][] = [];
  private readonly pool: Car[][] = [];
  private key(x: number, z: number) { return x * 65536 + z; }

  rebuild(cars: Car[]) {
    for (const cell of this.used) { cell.length = 0; this.pool.push(cell); }
    this.used.length = 0;
    this.cells.clear();
    for (const car of cars) {
      if (car.retired) continue;
      const key = this.key(Math.floor(car.x / 34), Math.floor(car.z / 34));
      let cell = this.cells.get(key);
      if (!cell) { cell = this.pool.pop() ?? []; this.cells.set(key, cell); this.used.push(cell); }
      cell.push(car);
    }
  }

  near(car: Car, into: Car[]) {
    into.length = 0;
    const x = Math.floor(car.x / 34), z = Math.floor(car.z / 34);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const cell = this.cells.get(this.key(x + dx, z + dz));
      if (cell) for (const other of cell) if (other !== car) into.push(other);
    }
  }
}

export class Driver {
  state: Intent = 'race';
  targetSpeed = 0;
  ttc = Infinity;
  threat: Car | undefined;
  readonly look = { x: 0, y: 0, z: 0, h: 0 };
  readonly goal = { x: 0, y: 0, z: 0, h: 0 };
  readonly personality: { aggression: number; response: number; risk: number; braking: number;
    passing: number; consistency: number; corner: number; error: number };
  private readonly track: Track;
  private readonly rng: () => number;
  private readonly base: number;
  private readonly near: Car[] = [];
  private lane = 0;
  private offset = 0;
  private hold = 0;
  private stalled = 0;
  private reverse = 0;
  private escape = 0;
  private integral = 0;
  private error = 0;
  private deviation = 0;
  private mistake = 0;
  stuckEvents = 0;
  needsRecovery = false;

  constructor(track: Track, difficulty: Difficulty, rng: () => number, gridLane: number) {
    this.track = track; this.rng = rng; this.base = pace[difficulty]; this.offset = gridLane;
    this.lane = gridLane;
    this.personality = {
      aggression: rng(), response: 8 + rng() * 5, risk: rng(), braking: 0.14 + rng() * 0.2,
      passing: rng(), consistency: rng(), corner: 0.96 + rng() * 0.08, error: 0.002 + rng() * 0.004,
    };
  }

  decide(car: Car, neighbors: Neighbors, dt: number, grip = 1) {
    const track = this.track, p = this.personality, s = car.projection.s;
    const node = track.at(s), speed = Math.max(0, car.speed);
    const headingError = angle(car.h - node.h);
    this.hold = Math.max(0, this.hold - dt);
    this.mistake = Math.max(0, this.mistake - dt);
    if (!this.mistake && this.rng() < p.error && speed > 16) {
      this.mistake = 0.65; this.deviation = (this.rng() - 0.5) * 2.4 * (1 - 0.65 * p.consistency);
    }
    this.targetSpeed = track.at(s + 2 + speed * p.braking).speed * this.base * p.corner;
    if (track.id === 'nordschleife') this.targetSpeed *= Math.sqrt(grip);
    this.state = node.braking && speed >= this.targetSpeed - 1 ? 'brake'
      : Math.abs(node.curvature) > 0.011 ? 'corner' : speed < this.targetSpeed - 2 ? 'accelerate' : 'race';
    const dn = Math.abs(car.projection.lateral);
    this.stalled = speed < 1.6 ? this.stalled + dt : 0;
    this.escape = dn > node.width + 1 || Math.abs(headingError) > 1.2 ? this.escape + dt : Math.max(0, this.escape - 2 * dt);
    if (this.reverse > 0) this.reverse = Math.max(0, this.reverse - dt);
    else if (this.stalled > 2.4) {
      this.reverse = 1.45; this.stalled = 0; this.stuckEvents++;
    }
    this.needsRecovery = this.escape > 8 || this.stalled > 2.3 && car.offTime > 8;
    this.threat = undefined;
    this.ttc = Infinity;
    if (this.reverse > 0 || this.escape > 0.2) {
      this.state = this.reverse > 0 ? 'unstick' : 'recover';
      this.lane = 0; this.hold = 0;
      this.targetSpeed = this.reverse > 0 ? -4 : Math.abs(headingError) > 0.7 ? 6 : 12;
      return;
    }
    if (car.progress < 70) {
      this.targetSpeed = Math.min(this.targetSpeed, 22 + 3 * p.aggression);
      return;
    }

    neighbors.near(car, this.near);
    let front: Car | undefined, rear: Car | undefined, gap = 38, rearGap = 11;
    const lateral = car.projection.lateral;
    for (const other of this.near) {
      const d = mod(other.projection.s - s + track.length / 2, track.length) - track.length / 2;
      if (d > 0 && d < gap && Math.abs(other.projection.lateral - car.projection.lateral) < 3.2) {
        front = other; gap = d;
      }
      if (d < 0 && -d < rearGap && other.speed > speed + 1.5) { rear = other; rearGap = -d; }
      const rx = other.x - car.x, rz = other.z - car.z, vx = other.vx - car.vx, vz = other.vz - car.vz;
      const t = -(rx * vx + rz * vz) / Math.max(0.01, vx * vx + vz * vz);
      const projected = Math.hypot(rx + vx * t, rz + vz * t);
      if (d > -2 && t > 0 && t < this.ttc && projected < 2.35) { this.ttc = t; this.threat = other; }
    }
    const laneClear = (target: number, ignore?: Car) => !this.near.some(other => {
      if (other === ignore) return false;
      const gap = mod(other.projection.s - s + track.length / 2, track.length) - track.length / 2;
      const after = gap + (other.speed - speed) * 0.8;
      if (Math.min(gap, after) > 8 || Math.max(gap, after) < -7) return false;
      const otherLane = other.projection.lateral;
      return otherLane > Math.min(lateral, target) - 2.85 && otherLane < Math.max(lateral, target) + 2.85;
    });
    if (front) {
      const closing = speed - front.speed;
      const clearRun = track.id !== 'nordschleife' || (track.at(s + 45).passing && track.at(s + 90).passing &&
        Math.abs(node.curvature) < 0.003 && speed > 21);
      if (!this.hold && node.passing && clearRun && gap < 28 && (closing > 1.2 || gap < 8) && p.passing + p.aggression > 0.42) {
        const preferred = Math.min(3.8, node.width - 1.65) * (front.projection.lateral > 0 ? -1 : 1);
        const lane = laneClear(preferred, front) ? preferred : laneClear(-preferred, front) ? -preferred : 0;
        if (lane && Math.abs(lane - front.projection.lateral) > 2.7) {
          this.lane = lane; this.hold = 1.8 + p.risk;
        }
      }
      if (this.hold && Math.abs(this.lane - front.projection.lateral) > 2.6) {
        this.state = this.lane < 0 ? 'pass-left' : 'pass-right';
      } else {
        this.state = 'follow';
        if (track.id === 'nordschleife' && !this.hold && laneClear(node.ideal, front)) this.lane = node.ideal;
        this.targetSpeed = Math.min(this.targetSpeed, Math.max(0, front.speed + (gap - 6 - speed * 0.2) * 0.8));
      }
    } else if (rear && rearGap > 8 && !this.hold && node.passing && p.aggression > 0.73 &&
      laneClear(clamp(rear.projection.lateral, -2.7, 2.7))) {
      this.lane = clamp(rear.projection.lateral, -2.7, 2.7); this.hold = 0.9; this.state = 'defend';
    } else if (!this.hold) {
      if (Math.abs(this.offset - node.ideal) > 0.7) this.state = 'return';
      this.lane = laneClear(node.ideal) ? node.ideal : clamp(lateral, -5.3, 5.3);
    } else if (Math.abs(this.lane) > 3) {
      this.state = this.lane < 0 ? 'pass-left' : 'pass-right';
    }
    if (this.threat && this.ttc < 0.72) {
      this.state = 'avoid';
      this.targetSpeed = Math.min(this.targetSpeed, Math.max(2, this.threat.speed - 5));
    }
  }

  control(car: Car, dt: number) {
    const p = this.personality, track = this.track, speed = Math.max(0, car.speed);
    const s = car.projection.s, base = track.at(s);
    const narrow = track.id === 'nordschleife' || track.id === 'monaco';
    const ahead = track.at(s + speed * 0.8);
    const room = narrow ? Math.min(base.width - 1.65, ahead.width - 1.65, base.passing && ahead.passing ? 3.25 : 1.85) : 7;
    this.lane = clamp(this.lane, -room, room);
    this.offset += (clamp(this.lane + (this.mistake > 0 ? this.deviation : 0), -room, room) - this.offset) * blend(2.2, dt);
    const look = this.state === 'recover' ? 9 : narrow ? clamp(5.5 + speed * 0.39, 7, 22) : clamp(6.5 + speed * 0.52, 7, 27);
    track.point(s + look, this.offset, this.look);
    track.point(s + look * 1.65, this.lane, this.goal);
    const dx = this.look.x - car.x, dz = this.look.z - car.z;
    const heading = angle(Math.atan2(dx, dz) - car.h);
    const delta = Math.atan2(2 * WHEELBASE * Math.sin(heading), Math.max(4, Math.hypot(dx, dz)));
    const skidCorrection = clamp(car.slip * (narrow ? 0.005 : 0.024), -0.09, 0.09);
    const steer = this.state === 'unstick'
      ? clamp(-angle(base.h - car.h) * 1.9 + Math.sign(car.projection.lateral) * 0.48, -1, 1)
      : clamp((delta + skidCorrection) / steeringLimit(speed, track.id), -1, 1);
    car.input.steer += (steer - car.input.steer) * blend(p.response, dt);
    const margin = narrow && (!base.passing || !ahead.passing) ? 0.08 * Math.max(0, Math.abs(car.projection.lateral) - 1.2) : 0;
    const error = this.targetSpeed * (1 - margin) - car.speed;
    this.integral = clamp(this.integral + error * dt, -3, 5);
    const derivative = clamp((error - this.error) / dt, -30, 30);
    this.error = error;
    const pedal = error * 0.33 + this.integral * 0.07 + derivative * 0.008 + 0.16 + speed * 0.007;
    car.input.throttle = this.state === 'unstick' ? 0 : clamp(pedal, 0, 1);
    car.input.brake = this.state === 'unstick' ? 0.75 : clamp(-pedal, 0, 1);
    car.input.handbrake = false;
  }

  recovered() { this.escape = this.stalled = this.reverse = this.integral = 0; this.needsRecovery = false; }
}
