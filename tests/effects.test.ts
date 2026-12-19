import { InstancedMesh, LineSegments, Points, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Effects } from '../src/rendering/effects.ts';
import { Track } from '../src/track/track.ts';
import { createCar } from '../src/vehicles/car.ts';

it('hält den Regenschauer nach zehn Minuten noch um die Kamera', () => {
  const effects = new Effects(), track = new Track('nordschleife'), camera = new Vector3(250, 586, -390);
  effects.setRain(true);
  effects.update([], track, 1, 600, 1, camera, false, 0.5);
  const rain = effects.group.children.find(item => item instanceof LineSegments)!;
  const drops = rain.geometry.getAttribute('position');
  let nearby = 0;
  for (let i = 0; i < rain.geometry.drawRange.count; i += 2) {
    if (Math.hypot(drops.getX(i), drops.getY(i), drops.getZ(i)) < 25) nearby++;
  }
  expect(nearby).toBeGreaterThan(10);
});

it('emittiert auch auf Low Staub, wenn nur ein Reifen den Kies berührt', () => {
  const track = new Track(), effects = new Effects(), pose = { x: 0, y: 0, z: 0, h: 0 };
  const car = createCar(0, '#ff5337', 'Test', track.point(30, track.width + 0.35, pose));
  car.projection.s = 30;
  expect(track.surfaceAt(track.width + 0.35)).toBe('asphalt');
  const points = effects.group.children.find(item => item instanceof Points)!;
  const camera = new Vector3();
  car.speed = car.vx = 3;
  effects.update([car], track, 1, 0.08, 0, camera, true);
  expect(points.visible).toBe(true);
  expect(points.geometry.drawRange.count).toBe(1);
  const color = points.geometry.getAttribute('color');
  expect(color.getX(0)).toBeGreaterThan(color.getZ(0));
  for (let i = 0; i < 15; i++) effects.update([], track, 1, 0.1, 0, camera, true);
  expect(points.visible).toBe(false);
});

it('raucht bei harter Bremsung, aber nicht beim normalen Rollen auf Asphalt', () => {
  const track = new Track(), effects = new Effects(), pose = { x: 0, y: 0, z: 0, h: 0 };
  const car = createCar(0, '#ff5337', 'Test', track.point(30, 0, pose));
  car.projection.s = 30;
  car.speed = car.vx = 18;
  const points = effects.group.children.find(item => item instanceof Points)!;
  const marks = effects.group.children.find(item => item instanceof InstancedMesh)!;
  const camera = new Vector3();
  effects.update([car], track, 1, 0.07, 0, camera, true);
  expect(points.visible).toBe(false);
  car.input.brake = 1;
  effects.update([car], track, 1, 0.07, 0, camera, true);
  expect(points.geometry.drawRange.count).toBe(2);
  expect(marks.count).toBe(2);
  effects.reset();
  expect(points.visible).toBe(false);
  expect(marks.count).toBe(0);
});
