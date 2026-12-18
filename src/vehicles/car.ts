import type { Projection } from '../track/track.ts';

export const liveries = [
  ['Solar', '#ff5337'], ['Glacier', '#4bcdf9'], ['Viper', '#bbf34e'], ['Orchid', '#bc88ff'],
  ['Saffron', '#ffc742'], ['Pearl', '#e8eefb'], ['Lagoon', '#20dabb'], ['Ember', '#ff759e'],
];
export const aliases = ['PLAYER', 'M. Vega', 'I. Sato', 'R. Novak', 'L. Silva', 'A. Okoro', 'J. Park', 'F. Laurent'];
export const maxCars = 16;
export interface Controls { throttle: number; brake: number; steer: number; handbrake: boolean }
export const controls = (): Controls => ({ throttle: 0, brake: 0, steer: 0, handbrake: false });
export interface Pose { x: number; y: number; z: number; h: number }
export interface Car extends Pose {
  id: number; color: string; name: string; mass: number; prev: Pose;
  vx: number; vz: number; yaw: number; speed: number; slip: number; steer: number;
  surface: 'asphalt' | 'grass' | 'gravel'; input: Controls; projection: Projection;
  progress: number; laps: number; lapStart: number; best: number; last: number;
  finish: number; distanceOnLap: number; collision: number; offTrack: number; resets: number;
  offTime: number; gear: number; rpm: number; wheel: number; prevWheel: number;
}

export function createCar(id: number, color: string, name: string, pose: Pose): Car {
  return {
    ...pose, prev: { ...pose }, id, color, name, mass: 1200, vx: 0, vz: 0, yaw: 0, speed: 0,
    slip: 0, steer: 0, surface: 'asphalt', input: controls(), projection: { s: 0, lateral: 0, index: 0, y: 0 },
    progress: 0, laps: 0, lapStart: -1, best: Infinity, last: 0, finish: Infinity, distanceOnLap: 0,
    collision: 0, offTrack: 0, resets: 0, offTime: 0, gear: 1, rpm: 0.15, wheel: 0, prevWheel: 0,
  };
}
