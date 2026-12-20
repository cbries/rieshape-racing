import { angle, blend, clamp } from '../core/math.ts';
import { elevation } from '../track/track.ts';
import type { Track } from '../track/track.ts';
import type { Car } from '../vehicles/car.ts';

export const STEP = 1 / 120;
export const steeringLimit = (speed: number, trackId?: Track['id']) =>
  (trackId === 'monaco' ? 0.68 : 0.53) / (1 + Math.max(0, speed - 9) * 0.036);
export const WHEELBASE = 2.64;
export const paved = (surface: Car['surface']) => surface === 'asphalt' || surface === 'concrete';
const friction = { asphalt: 1, grass: 0.48, gravel: 0.62, concrete: 0.92 };
const gravity = 9.81;

export function integrate(c: Car, track: Track, dt: number, gripScale = 1) {
  c.prev.x = c.x; c.prev.z = c.z; c.prev.y = c.y; c.prev.h = c.h;
  const { throttle, brake, steer, handbrake } = c.input;
  const sx = Math.sin(c.h), sz = Math.cos(c.h);
  let f = c.vx * sx + c.vz * sz;
  let l = c.vx * sz - c.vz * sx;
  const threeD = track.id === 'nordschleife' || track.id === 'monaco', p = track.node(c.projection.index);
  const bank = threeD ? track.crossfall(p, c.projection.lateral) : 0;
  const cos = threeD ? Math.cos(c.h - p.h) : 1, sin = threeD ? Math.sin(c.h - p.h) : 0;
  const along = f * cos - l * sin;
  const load = 1 + p.dip * along ** 2 / gravity;
  const flying = c.air > 0 || load < 0;
  const grip = flying ? 0 : friction[c.surface] * gripScale * clamp(load, 0.25, 1.26);
  const gradeForce = flying ? 0 : -gravity * (p.grade * cos + bank * sin);
  const sideForce = flying ? 0 : gravity * (p.grade * sin - bank * cos);
  const reversing = brake > 0.05 && throttle < 0.05 && !handbrake && f <= 0.05;
  // The low reverse gear compensates for loose-surface rolling resistance while powered.
  const rolling = reversing || paved(c.surface) ? 0.26 : c.surface === 'grass' ? 2.4 : 3.8;
  const drag = (flying ? 0 : rolling) + (threeD ? 0.00135 * (1 - c.draft) : 0.0026) * f * f;
  const drive = reversing ? -5 * brake : throttle * Math.max(2.4, 11.4 - Math.max(0, f) * (threeD ? 0.085 : 0.13));
  const stopping = (brake * (reversing ? 0 : 17) + (handbrake ? 5.2 : 0)) * grip;
  const transfer = threeD ? clamp((drive - stopping) * 0.018, -0.28, 0.2) : 0;
  const force = drive * Math.min(1, grip * (1 + transfer)) * 1200 / c.mass;
  const resistance = Math.min(Math.abs(f) / dt, drag + stopping);
  const parked = !throttle && !brake && Math.abs(f) < 0.04 && !flying;
  f = clamp(f + (force + (parked ? 0 : gradeForce) - Math.sign(f) * resistance) * dt, -8.5, threeD ? 72 : 64);
  c.steer += (steer * steeringLimit(Math.abs(f), track.id) - c.steer) * blend(13, dt);
  const yawLimit = (handbrake ? 16 : 12.5) * grip * (1 - Math.abs(transfer) * 0.45) / Math.max(7, Math.abs(f));
  const support = sideForce / Math.max(7, Math.abs(f));
  const yaw = clamp(Math.tan(c.steer) * f / WHEELBASE, Math.min(0, support - yawLimit), Math.max(0, support + yawLimit));
  if (!flying) c.yaw += (yaw - c.yaw) * blend(handbrake ? 12 : 8, dt);
  c.h = angle(c.h + c.yaw * dt);
  // Keep the momentum vector across the yaw update; tires then bleed the resulting slip.
  const rotation = c.yaw * dt;
  const nextL = l * Math.cos(rotation) - f * Math.sin(rotation);
  f = f * Math.cos(rotation) + l * Math.sin(rotation);
  l = (nextL + (parked ? 0 : sideForce * dt)) * Math.exp(-(handbrake ? 1.7 : 12.5) * grip * dt);
  c.slip = l;
  c.speed = f;
  c.vx = Math.sin(c.h) * f + Math.cos(c.h) * l;
  c.vz = Math.cos(c.h) * f - Math.sin(c.h) * l;
  c.x += c.vx * dt; c.z += c.vz * dt;
  c.gear = f < -0.02 ? -1 : Math.min(6, Math.floor(Math.max(0, f) / 10.2) + 1);
  c.rpm = clamp(0.16 + (Math.abs(f) - Math.max(0, c.gear - 1) * 10.2) * 0.073 + throttle * 0.08, 0.15, 1);
  c.prevWheel = c.wheel;
  c.wheel = (c.wheel + f * dt / 0.34) % (2 * Math.PI);
  c.collision = Math.max(0, c.collision - dt);
  if (threeD && !c.air) {
    const { index, lateral } = c.projection;
    const slope = (elevation(track.node(index + 1), lateral) - elevation(track.node(index - 1), lateral)) / (2 * track.step);
    c.vy = slope * along + bank * (f * sin + l * cos);
  }
  projectSurface(c, track);
  const lateral = c.projection.lateral;
  const extent = threeD ? 0.99 * Math.abs(cos) + 2.06 * Math.abs(sin) : 0.95;
  const depth = Math.abs(lateral) - ((threeD ? track.railAt(c.projection.s) : track.barrier) - extent);
  let hit = false;
  if (depth > 0) {
    hit = railContact(c, track, depth);
    if (threeD) projectSurface(c, track);
  }
  if (threeD) {
    let compression = clamp(load - 1, -1, 1);
    if (flying) {
      const height = c.prev.y + c.vy * dt - gravity * dt * dt / 2;
      c.vy -= gravity * dt;
      if (height > c.y || load < 0) {
        c.air += dt;
        c.y = Math.max(c.y, height);
        compression = -1;
      } else {
        compression = clamp((p.grade * along - c.vy) / 3, 0, 1);
        c.air = 0;
      }
    }
    c.compression += (compression - c.compression) * blend(16, dt);
  }
  return hit;
}

function railContact(c: Car, track: Track, depth: number) {
  const lateral = c.projection.lateral;
  const side = Math.sign(lateral), h = track.node(c.projection.index).h;
  const nx = Math.cos(h) * side, nz = -Math.sin(h) * side;
  c.x -= nx * depth; c.z -= nz * depth;
  const outward = c.vx * nx + c.vz * nz;
  if (outward <= 0) return false;
  c.vx = (c.vx - 1.35 * outward * nx) * 0.85;
  c.vz = (c.vz - 1.35 * outward * nz) * 0.85;
  const hit = outward > 2.3 && !c.collision;
  if (hit) c.collision = 0.5;
  return hit;
}

export function projectSurface(c: Car, track: Track) {
  track.project(c.x, c.z, c.projection.index, c.projection,
    track.id === 'monaco' ? c.projection.s : undefined);
  c.y = c.projection.y;
  c.surface = track.surfaceAt(c.projection.lateral, c.projection.s);
}

export function collide(a: Car, b: Car) {
  if (Math.abs(a.y - b.y) > 1.55) return false;
  const ax = Math.sin(a.h), az = Math.cos(a.h), bx = Math.sin(b.h), bz = Math.cos(b.h);
  let nx = 0, nz = 0, depth = Infinity;
  for (let i = 0; i < 4; i++) {
    const x = i === 0 ? ax : i === 1 ? az : i === 2 ? bx : bz;
    const z = i === 0 ? az : i === 1 ? -ax : i === 2 ? bz : -bx;
    const d = (b.x - a.x) * x + (b.z - a.z) * z;
    const radius = (fx: number, fz: number) => 2.06 * Math.abs(x * fx + z * fz) + 0.99 * Math.abs(x * fz - z * fx);
    const overlap = radius(ax, az) + radius(bx, bz) - Math.abs(d);
    if (overlap <= 0) return false;
    if (overlap < depth) { depth = overlap; nx = x * Math.sign(d || 1); nz = z * Math.sign(d || 1); }
  }
  const weight = b.mass / (a.mass + b.mass);
  a.x -= nx * depth * weight; a.z -= nz * depth * weight;
  b.x += nx * depth * (1 - weight); b.z += nz * depth * (1 - weight);
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return false;
  const impulse = closing * 1.22;
  a.vx -= nx * impulse * weight; a.vz -= nz * impulse * weight;
  b.vx += nx * impulse * (1 - weight); b.vz += nz * impulse * (1 - weight);
  const hit = closing > 1.8 && !a.collision && !b.collision;
  if (hit) a.collision = b.collision = 0.45;
  return hit;
}
