import { angle, lerp, mod } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import type { Car } from '../vehicles/car.ts';

const rate = 10, stride = 4, limit = 2400 * rate * stride;
export const validTrace = (value: unknown): value is number[] => Array.isArray(value) && value.length >= 2 * stride &&
  value.length <= limit && value.length % stride === 0 && value.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 2_100_000);

// Only poses, never controls or a second simulated car. Sampling follows the physics clock.
export class LapGhost {
  best?: number[];
  completed?: number[];
  private start = -1;
  private laps = 0;
  private trace: number[] = [];

  constructor(best?: number[]) { this.best = best; }

  capture(car: Car, clock: number) {
    if (car.lapStart < 0) return;
    if (this.start !== car.lapStart) {
      this.completed = car.laps > this.laps && this.trace.length < limit ? this.trace : undefined;
      this.laps = car.laps;
      this.start = car.lapStart;
      this.trace = [];
    }
    if (this.trace.length >= limit || (clock - this.start) * rate < this.trace.length / stride) return;
    this.trace.push(Math.round(car.projection.s * 100), Math.round(car.projection.lateral * 100),
      Math.round(car.h * 1000), Math.round(car.y * 100));
  }

  pose(track: Track, elapsed: number) {
    const data = this.best, frame = elapsed * rate, i = Math.floor(frame) * stride;
    if (!data || frame < 0 || i + stride >= data.length) return;
    const t = frame % 1, j = i + stride;
    const s = data[i] / 100, length = track.length;
    const along = s + (mod(data[j] / 100 - s + length / 2, length) - length / 2) * t;
    const lateral = lerp(data[i + 1], data[j + 1], t) / 100;
    const p = track.point(along, lateral, { x: 0, y: 0, z: 0, h: 0 }), road = track.at(along);
    p.h = data[i + 2] / 1000 + angle((data[j + 2] - data[i + 2]) / 1000) * t;
    p.y = lerp(data[i + 3], data[j + 3], t) / 100;
    return { ...p, pitch: -Math.atan(road.grade), roll: Math.atan(track.crossfall(road, lateral)) };
  }
}
