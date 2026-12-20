import { angle, clamp } from '../core/math.ts';
import { steeringLimit, WHEELBASE } from '../physics/physics.ts';
import type { Track } from '../track/track.ts';
import type { Car, Controls } from '../vehicles/car.ts';

const target = { x: 0, y: 0, z: 0, h: 0 };

export function childAssist(input: Controls, car: Car, track: Track, grip: number): Controls {
  if (input.brake > 0.05 && car.speed < 2) return { ...input, throttle: 0 };

  const speed = Math.max(0, car.speed);
  const look = clamp(6.5 + speed * 0.52, 7, 27);
  track.point(car.projection.s + look, 0, target);
  const dx = target.x - car.x, dz = target.z - car.z;
  const heading = angle(Math.atan2(dx, dz) - car.h);
  const delta = Math.atan2(2 * WHEELBASE * Math.sin(heading), Math.max(4, Math.hypot(dx, dz)));
  const guide = clamp((delta + clamp(car.slip * 0.024, -0.09, 0.09)) / steeringLimit(speed, track.id), -1, 1);
  const targetSpeed = Math.min(22, track.at(car.projection.s + 2 + speed * 0.3).speed * 0.72 * Math.sqrt(grip));
  const excess = speed - targetSpeed;
  const brake = Math.max(input.brake, clamp(excess * 0.3, 0, 1));
  return {
    steer: clamp(guide + input.steer * 0.3, -1, 1),
    throttle: brake > 0.05 ? 0 : input.throttle * clamp((targetSpeed - speed) * 0.4, 0, 1),
    brake,
    handbrake: input.handbrake,
  };
}
